import { emptyDrawing, toInkml, drawingFormat, editDrawing, editDrawingResult, flattenInkTiming } from '@inkcommons/core/editor/host';
import { checkMathResult, FormulaHandoffs, MATH_VOCABULARIES, readMathAnnotation, readRecognitionInk, supportsMathVocabulary, updateMathRegions, type MathResult } from '@inkcommons/core';
import type { Attachment, CallOptions, CreateResult, DefiniteFailure, EditResult, FlattenResult, FormulaReadResult, FormulaStrokeSelection, InkContext, InkFormat, InkHost, ReferenceWrite, RemoveResult } from './host';
import { loadFormulaReader, type FormulaLoad, type FormulaReader, type FormulaRuntime } from './formula/loader';
import { mountStrokeSelection } from './formula/select';
import { createFormulaSession, type FormulaSession } from './formula/session';
import { requireSafeSvg } from './safe-svg';
import { mountPreview, type PreviewHandle, type PreviewOptions } from './preview';

type DrawingEditResult = Awaited<ReturnType<typeof editDrawingResult>>;
type HostDrawOptions = NonNullable<Parameters<typeof editDrawingResult>[2]>;

export interface EditorAdapter {
  edit(container: HTMLElement, source: string, options: HostDrawOptions): Promise<DrawingEditResult>;
  create?(container: HTMLElement, source: string, options: HostDrawOptions): Promise<DrawingEditResult>;
}
export interface PluginOptions {
  /** Optional editor injection for host integration tests; production defaults to InkCommons Editor. */
  editor?: EditorAdapter;
  gridVisible?: boolean;
  gridSpacing?: number;
  /** Instantiates the verified maths module; for host integration tests. Production uses the InkCommons Recognition glue. */
  formulaRuntime?: FormulaRuntime;
}
export interface FormulaReadOptions extends OperationOptions {
  /**
   * Trace ordinals of the formula, in writing order. Default: every trace of the drawing. A stored
   * region with exactly these traces is reopened without loading the model. The returned session
   * lives until it is closed, this signal aborts or the plugin is disposed.
   */
  strokes?: readonly number[];
  /**
   * The `revision` that `selectFormulaStrokes` returned with `strokes`. When given, the reading is
   * refused as `stale` if those traces changed since the selection (their text or channels, or
   * other traces at these ordinals). Without it, the strokes are read as they are now.
   */
  revision?: string;
  /** Integer from 1 to 16. Default 5. */
  maxCandidates?: number;
}
export interface FormulaSelectOptions extends OperationOptions {
  /** Trace ordinals selected at first, for instance the previous selection. */
  strokes?: readonly number[];
}
export interface OperationOptions { signal?: AbortSignal }
export interface CreateOptions extends OperationOptions { storage?: 'attachment' | 'inline' }
export interface InkCommonsPlugin {
  create(context: InkContext, options?: CreateOptions): Promise<CreateResult>;
  edit(context: InkContext, occurrenceToken: unknown, options?: OperationOptions): Promise<EditResult>;
  remove(context: InkContext, occurrenceToken: unknown, options: OperationOptions & { deleteAttachment: boolean }): Promise<RemoveResult>;
  flatten(context: InkContext, occurrenceToken: unknown, options: OperationOptions & { mode: 'copy' | 'overwrite' }): Promise<FlattenResult>;
  mountPreview(container: HTMLElement, context: InkContext, occurrenceToken: unknown, options?: PreviewOptions): PreviewHandle;
  /** Read handwritten maths locally. `unsupported` without the host's optional formula capability. */
  readFormula(context: InkContext, occurrenceToken: unknown, options?: FormulaReadOptions): Promise<FormulaReadResult>;
  /**
   * Let the writer choose the strokes of a formula in `container`, with a loop, a click or the
   * keyboard. Pass the result to `readFormula` as `strokes`. Nothing is read or written but the
   * drawing; the view is removed when the writer confirms or cancels, or the signal aborts.
   */
  selectFormulaStrokes(container: HTMLElement, context: InkContext, occurrenceToken: unknown, options?: FormulaSelectOptions): Promise<FormulaStrokeSelection>;
  dispose(): void;
}
const textError = (error: unknown): string => error instanceof Error ? error.message : String(error);
const cancelled = (): DefiniteFailure => ({ status: 'cancelled' });
const failed = (error: unknown): DefiniteFailure => ({ status: 'failed', message: textError(error) });
function safeSource(source: string): void {
  if (source.length > 4_000_000 || /<!DOCTYPE/i.test(source)) throw new Error('Unsupported or oversized drawing.');
  if (drawingFormat(source) === 'svg') requireSafeSvg(source);
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) { Object.freeze(value); for (const v of Object.values(value)) deepFreeze(v); }
  return value;
}

/**
 * Revision of the traces `strokes` of an InkML drawing, or null: the strokes and the region digest
 * Core computes for formula hand-offs, a 64-bit hash of the trace identifiers, effective channels
 * and original sample text of each stroke, in order.
 */
function strokesRevision(source: string, strokes: readonly number[]): string | null {
  const find = (text: string) => readMathAnnotation(text).regions.find(r => r.strokes.length === strokes.length && r.strokes.every((s, i) => s === strokes[i]));
  try {
    const region = find(source) ?? find(updateMathRegions(source, [{ strokes, result: null }]));
    return region ? `${strokes.join(' ')}#${region.digest}` : null;
  } catch { return null; }
}

/** A plugin instance owns its operations; it never owns the host's vault or note editor. */
export function createInkCommonsPlugin(host: InkHost, options: PluginOptions = {}): InkCommonsPlugin {
  let disposed = false;
  const pending = new Set<AbortController>();
  const previews = new Set<PreviewHandle>();
  const editor: EditorAdapter = options.editor ?? {
    edit: editDrawingResult,
    async create(container, source, editorOptions) {
      // The result API opens the ordinal timeline for empty InkML. Creation needs
      // the drawing UI; keep the result API for editing protected existing ink.
      const text = await editDrawing(container, source, editorOptions);
      if (text === null) return { status: 'cancelled' };
      return text === source ? { status: 'unchanged' } : { status: 'saved', text };
    },
  };
  const acquire = (external?: AbortSignal) => {
    const controller = new AbortController(); pending.add(controller);
    const abort = () => controller.abort();
    if (disposed || external?.aborted) abort(); else external?.addEventListener('abort', abort, { once: true });
    return { signal: controller.signal, done: () => { pending.delete(controller); external?.removeEventListener('abort', abort); } };
  };
  // Revisions of each occurrence's drawing as far as this plugin knows: they change on its own
  // writes and when a formula session finds a different drawing. Never a content digest.
  // Opaque occurrence tokens get a number by identity; object tokens are not kept alive.
  const objectTokens = new WeakMap<object, number>(), valueTokens = new Map<unknown, number>();
  let nextToken = 0;
  const occurrenceKey = (occurrence: unknown): number => {
    const map = (typeof occurrence === 'object' && occurrence !== null) || typeof occurrence === 'function' ? objectTokens as unknown as Map<unknown, number> : valueTokens;
    if (!map.has(occurrence)) map.set(occurrence, nextToken++);
    return map.get(occurrence)!;
  };
  const drawingKey = (context: InkContext, occurrence: unknown) => JSON.stringify([context.vaultId, context.noteId, occurrenceKey(occurrence)]);
  const generations = new Map<string, number>();
  const generation = (context: InkContext, occurrence: unknown) => String(generations.get(drawingKey(context, occurrence)) ?? 0);
  const changed = (context: InkContext, occurrence: unknown) => { const key = drawingKey(context, occurrence); generations.set(key, (generations.get(key) ?? 0) + 1); };
  const sessions = new Set<FormulaSession>();
  const handoffs = new FormulaHandoffs(host.formula?.vocabularies ? { vocabularies: host.formula.vocabularies } : {});
  let loading: Promise<FormulaLoad> | null = null;
  let reader: FormulaReader | null = null;
  const loader = new AbortController();
  const editorOptions = (signal: AbortSignal): HostDrawOptions => ({ tool: 'free', sketch: true, full: true, ink: 'full', expandable: true, minWidth: 1200, minHeight: 800, signal, gridVisible: options.gridVisible, gridSpacing: options.gridSpacing, storage: host.editorStorage, renderMermaid: host.renderMermaid });
  const validate = async (context: InkContext, call: CallOptions): Promise<DefiniteFailure | null> => {
    if (call.signal.aborted) return cancelled();
    try { const result = await host.validateContext(context, call); return result.status === 'valid' ? (call.signal.aborted ? cancelled() : null) : result; }
    catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
  };
  const insertCreated = async (context: InkContext, attachment: Attachment, call: CallOptions, insert: () => Promise<ReferenceWrite>): Promise<CreateResult> => {
    if (call.signal.aborted) return { status: 'unlinked', attachment, reason: 'cancelled' };
    try {
      const result = await insert();
      if (result.status === 'inserted') return { status: 'created', attachment, occurrenceToken: result.occurrenceToken };
      if (result.status === 'unknown') return { status: 'unknown', operation: 'insert', attachment, path: result.path, message: result.message };
      return { status: 'unlinked', attachment, reason: result.status };
    } catch (error) { return { status: 'unknown', operation: 'insert', attachment, message: textError(error) }; }
  };
  const createFile = async (context: InkContext, content: string, format: InkFormat, call: CallOptions, insert: (attachment: Attachment) => Promise<ReferenceWrite>): Promise<CreateResult> => {
    if (call.signal.aborted) return cancelled();
    try {
      const created = await host.createAttachmentConditionally!(context, { content, format }, call);
      if (created.status === 'unknown') return { status: 'unknown', operation: 'create', attachment: created.attachment, path: created.path, message: created.message };
      if (created.status !== 'created') return created;
      return insertCreated(context, created.attachment, call, () => insert(created.attachment));
    } catch (error) { return { status: 'unknown', operation: 'create', message: textError(error) }; }
  };
  const read = async (context: InkContext, occurrence: unknown, call: CallOptions) => {
    if (!host.readAttachment) return { status: 'unsupported' } as const;
    try { return await host.readAttachment(context, occurrence, call); }
    catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
  };
  const replace = async (context: InkContext, occurrenceToken: unknown, attachment: Attachment, content: string, format: InkFormat, call: CallOptions): Promise<EditResult> => {
    if (!host.replaceAttachmentConditionally) return { status: 'unsupported' };
    if (call.signal.aborted) return cancelled();
    // Any dispatched replacement may change the ink: readings of this occurrence become stale.
    changed(context, occurrenceToken);
    try {
      const result = await host.replaceAttachmentConditionally(context, { occurrenceToken, attachment, content, format }, call);
      return result.status === 'unknown' ? { status: 'unknown', operation: 'replace', attachment: result.attachment ?? attachment, path: result.path, message: result.message } : result;
    } catch (error) { return { status: 'unknown', operation: 'replace', attachment, message: textError(error) }; }
  };
  const create: InkCommonsPlugin['create'] = async (context, op = {}) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      if (call.signal.aborted) return cancelled();
      const storage = op.storage ?? 'attachment';
      if (storage !== 'attachment' && storage !== 'inline') return { status: 'unsupported' };
      if (storage === 'inline' ? !host.insertInlineInkConditionally : (!host.createAttachmentConditionally || !host.insertReferenceConditionally)) return { status: 'unsupported' };
      const invalid = await validate(context, call); if (invalid) return invalid;
      let result: DrawingEditResult;
      try { result = await (editor.create ?? editor.edit)(host.editorContainer(context), toInkml(emptyDrawing(1200, 800)), editorOptions(call.signal)); }
      catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
      if (call.signal.aborted || result.status === 'cancelled') return cancelled();
      if (result.status === 'emptied') return { status: 'emptied' };
      const content = result.status === 'unchanged' ? toInkml(emptyDrawing(1200, 800)) : result.text;
      const format = drawingFormat(content); if (!format) return failed('Unsupported drawing format.');
      try { safeSource(content); } catch (error) { return failed(error); }
      if (storage === 'inline' && format !== 'inkml') return { status: 'unsupported', format, draft: content };
      const stale = await validate(context, call); if (stale) return stale;
      if (storage === 'inline') {
        if (call.signal.aborted) return cancelled();
        try {
          const inserted = await host.insertInlineInkConditionally!(context, { content, selectionToken: context.selectionToken }, call);
          if (inserted.status === 'inserted') return { status: 'created-inline', occurrenceToken: inserted.occurrenceToken };
          if (inserted.status === 'unknown') return { status: 'unknown', operation: 'insert-inline', path: inserted.path, message: inserted.message };
          return inserted;
        } catch (error) { return { status: 'unknown', operation: 'insert-inline', message: textError(error) }; }
      }
      return await createFile(context, content, format, call, attachment => host.insertReferenceConditionally!(context, { attachment, selectionToken: context.selectionToken }, call));
    } finally { lease.done(); }
  };
  const edit: InkCommonsPlugin['edit'] = async (context, occurrence, op = {}) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call); if (invalid) return invalid;
      const input = await read(context, occurrence, call); if (input.status !== 'read') return input;
      if (call.signal.aborted) return cancelled();
      let result: DrawingEditResult;
      try { safeSource(input.content); result = await editor.edit(host.editorContainer(context), input.content, editorOptions(call.signal)); }
      catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
      if (call.signal.aborted || result.status === 'cancelled') return cancelled();
      if (result.status !== 'saved') return result;
      const format = drawingFormat(result.text); if (!format) return { status: 'unsupported' };
      try { safeSource(result.text); } catch (error) { return failed(error); }
      return await replace(context, occurrence, input.attachment, result.text, format, call);
    } finally { lease.done(); }
  };
  const remove: InkCommonsPlugin['remove'] = async (context, occurrence, op) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call); if (invalid) return invalid;
      if (!host.removeReferenceConditionally || !host.readAttachment) return { status: 'unsupported' };
      const input = await read(context, occurrence, call); if (input.status !== 'read') return input;
      if (op.deleteAttachment) {
        if (!host.confirm || !host.trashAttachmentConditionally) return { status: 'unsupported' };
        let agreed: boolean; try { agreed = await host.confirm(context, { kind: 'delete-attachment', attachment: input.attachment }, call); } catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
        if (!agreed || call.signal.aborted) return cancelled();
      }
      if (call.signal.aborted) return cancelled();
      try {
        const result = await host.removeReferenceConditionally(context, { occurrenceToken: occurrence, attachment: input.attachment }, call);
        if (result.status === 'unknown') return { status: 'unknown', operation: 'remove', attachment: input.attachment, path: result.path, message: result.message };
        if (result.status !== 'removed') return result;
      } catch (error) { return { status: 'unknown', operation: 'remove', attachment: input.attachment, message: textError(error) }; }
      if (!op.deleteAttachment) return { status: 'removed', attachment: 'kept' };
      if (call.signal.aborted) return { status: 'removed', attachment: 'kept', reason: 'cancelled' };
      try {
        const result = await host.trashAttachmentConditionally!(context, input.attachment, call);
        if (result.status === 'trashed') return { status: 'removed', attachment: 'trashed' };
        if (result.status === 'unknown') return { status: 'unknown', operation: 'trash', attachment: input.attachment, path: result.path, message: result.message };
        return { status: 'removed', attachment: 'kept', reason: result.status };
      } catch (error) { return { status: 'unknown', operation: 'trash', attachment: input.attachment, message: textError(error) }; }
    } finally { lease.done(); }
  };
  const flatten: InkCommonsPlugin['flatten'] = async (context, occurrence, op) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      if (op.mode !== 'copy' && op.mode !== 'overwrite') return { status: 'unsupported' };
      const invalid = await validate(context, call); if (invalid) return invalid;
      const input = await read(context, occurrence, call); if (input.status !== 'read') return input;
      let flattened: string | null;
      try { safeSource(input.content); flattened = await flattenInkTiming(input.content); } catch (error) { return failed(error); }
      if (call.signal.aborted) return cancelled();
      if (flattened === null) return { status: 'unsupported' };
      if (flattened === input.content) return { status: 'unchanged' };
      if (op.mode === 'overwrite') {
        if (!host.confirm || !host.replaceAttachmentConditionally) return { status: 'unsupported' };
        let agreed: boolean; try { agreed = await host.confirm(context, { kind: 'flatten-overwrite', attachment: input.attachment }, call); } catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
        if (!agreed || call.signal.aborted) return cancelled();
        return await replace(context, occurrence, input.attachment, flattened, input.attachment.format, call);
      }
      if (!host.insertCopyReferenceConditionally || !host.createAttachmentConditionally) return { status: 'unsupported' };
      const stale = await validate(context, call); if (stale) return stale;
      return await createFile(context, flattened, input.attachment.format, call, attachment => host.insertCopyReferenceConditionally!(context, { occurrenceToken: occurrence, attachment }, call));
    } finally { lease.done(); }
  };
  const load = async (signal: AbortSignal): Promise<FormulaLoad> => {
    const formula = host.formula!;
    if (reader) return { status: 'ready', reader };
    // One load for every caller; a caller that leaves does not cancel it for the others.
    loading ??= loadFormulaReader((artifact, call) => formula.readArtifact(artifact, call), formula.model, { signal: loader.signal, prior: formula.prior, runtime: options.formulaRuntime })
      .then(result => { if (result.status === 'ready') reader = result.reader; else loading = null; return result; });
    const left = new Promise<FormulaLoad>(resolve => {
      if (signal.aborted) resolve({ status: 'cancelled' });
      signal.addEventListener('abort', () => resolve({ status: 'cancelled' }), { once: true });
    });
    return Promise.race([loading, left]);
  };
  const readFormula: InkCommonsPlugin['readFormula'] = async (context, occurrence, op = {}) => {
    const formula = host.formula;
    if (!formula || !host.readAttachment) return { status: 'unsupported', reason: 'capability' };
    const vocabularies = formula.vocabularies ?? MATH_VOCABULARIES;
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call); if (invalid) return invalid;
      const revision = generation(context, occurrence);
      const input = await read(context, occurrence, call); if (input.status !== 'read') return input as Exclude<typeof input, { status: 'unsupported' }>;
      if (call.signal.aborted) return cancelled();
      const source = input.content;
      try { safeSource(source); } catch (error) { return failed(error); }
      if (drawingFormat(source) !== 'inkml') return { status: 'unsupported', reason: 'format' };
      let ink;
      try { ink = readRecognitionInk(source); } catch { return { status: 'unsupported', reason: 'format' }; }
      const strokes = [...(op.strokes ?? ink.map((_, i) => i))];
      if (!strokes.length || new Set(strokes).size !== strokes.length || strokes.some(s => !Number.isInteger(s) || s < 0 || s >= ink.length || !ink[s].length)) {
        return { status: 'unsupported', reason: 'strokes' };
      }
      // The writer chose these strokes in an earlier drawing.
      if (op.revision !== undefined && strokesRevision(source, strokes) !== op.revision) return { status: 'stale', reason: 'selection' };
      const annotation = readMathAnnotation(source, { vocabularies });
      if (annotation.status === 'unsupported' || annotation.status === 'invalid') return { status: 'unsupported', reason: 'annotation' };
      const stored = annotation.regions.find(r => r.strokes.length === strokes.length && r.strokes.every((s, i) => s === strokes[i]));
      if (stored && !stored.supported) return { status: 'unsupported', reason: 'vocabulary' };
      let result: MathResult, origin: 'stored' | 'recognized';
      if (stored?.result) { result = stored.result; origin = 'stored'; }
      else {
        if (annotation.regions.some(r => r.strokes.some(s => strokes.includes(s)))) return { status: 'unsupported', reason: 'strokes' };
        if (!supportsMathVocabulary(formula.model.vocabulary, vocabularies)) return { status: 'unsupported', reason: 'vocabulary' };
        const loaded = await load(call.signal);
        if (loaded.status === 'cancelled' || call.signal.aborted) return cancelled();
        if (loaded.status !== 'ready') return loaded;
        let value: unknown;
        try { value = await loaded.reader.recognize(strokes.map(s => ink[s]), { signal: call.signal, ...(op.maxCandidates === undefined ? {} : { maxCandidates: op.maxCandidates }) }); }
        catch (error) { return call.signal.aborted ? cancelled() : failed(error); }
        // A reading that arrives after cancellation is dropped.
        if (call.signal.aborted) return cancelled();
        const check = checkMathResult(value, strokes.map(s => ink[s].length), vocabularies);
        if (check === 'unsupported-vocabulary') return { status: 'unsupported', reason: 'vocabulary' };
        if (check === 'invalid') return failed('The maths reader returned an invalid result.');
        result = value as MathResult;
        if (result.partial || result.vocabulary !== formula.model.vocabulary || result.model.id !== formula.model.model.id || result.model.version !== formula.model.model.version) {
          return failed('The maths reader does not match its pinned model.');
        }
        try { updateMathRegions(source, [{ strokes, result }]); } catch { return { status: 'unsupported', reason: 'strokes' }; }
        origin = 'recognized';
      }
      if (!result.candidates.length) return { status: 'unsupported', reason: 'layout' };
      // The ink changed while it was read.
      if (generation(context, occurrence) !== revision) return { status: 'conflict' };
      const life = new AbortController();
      const end = () => life.abort();
      if (disposed || op.signal?.aborted) end(); else op.signal?.addEventListener('abort', end, { once: true });
      const session = createFormulaSession({
        host, context, occurrence, attachment: input.attachment, source, strokes: Object.freeze(strokes), result: deepFreeze(structuredClone(result)), origin, ink, handoffs,
        document: attachment => JSON.stringify([context.vaultId, context.noteId, occurrenceKey(occurrence), attachment.id]),
        revision: () => generation(context, occurrence),
        changed: () => changed(context, occurrence),
        validate: c => validate(context, c),
        read: c => read(context, occurrence, c),
        acquire, signal: life.signal,
        onClose: () => { sessions.delete(session); op.signal?.removeEventListener('abort', end); },
      });
      if (session.closed) return cancelled();
      sessions.add(session);
      return { status: 'ready', session };
    } finally { lease.done(); }
  };
  const selectFormulaStrokes: InkCommonsPlugin['selectFormulaStrokes'] = async (container, context, occurrence, op = {}) => {
    const formula = host.formula;
    if (!formula || !host.readAttachment) return { status: 'unsupported', reason: 'capability' };
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call); if (invalid) return invalid;
      const input = await read(context, occurrence, call); if (input.status !== 'read') return input as Exclude<typeof input, { status: 'unsupported' }>;
      if (call.signal.aborted) return cancelled();
      try { safeSource(input.content); } catch (error) { return failed(error); }
      if (drawingFormat(input.content) !== 'inkml') return { status: 'unsupported', reason: 'format' };
      let ink;
      try { ink = readRecognitionInk(input.content); } catch { return { status: 'unsupported', reason: 'format' }; }
      const annotation = readMathAnnotation(input.content, { vocabularies: formula.vocabularies ?? MATH_VOCABULARIES });
      if (annotation.status === 'unsupported' || annotation.status === 'invalid') return { status: 'unsupported', reason: 'annotation' };
      const strokes = await mountStrokeSelection(container, ink, { regions: annotation.regions.map(r => r.strokes), strokes: op.strokes, signal: call.signal });
      if (!strokes || call.signal.aborted) return cancelled();
      const revision = strokesRevision(input.content, strokes);
      return revision === null ? failed('The selected strokes cannot form a formula region.') : { status: 'selected', strokes: Object.freeze(strokes), revision };
    } finally { lease.done(); }
  };
  const api: InkCommonsPlugin = {
    create, edit, remove, flatten, readFormula, selectFormulaStrokes,
    mountPreview(container, context, occurrence, op = {}) {
      if (disposed) return { ready: Promise.resolve({ status: 'cancelled' }), dispose() {} };
      const handle = mountPreview(host, container, context, occurrence, { ...op, onResult: result => {
        try { host.reportResult(result); } finally { op.onResult?.(result); }
      }, edit: signal => edit(context, occurrence, { signal }), remove: (deleteAttachment, signal) => remove(context, occurrence, { signal, deleteAttachment }) });
      previews.add(handle);
      const dispose = handle.dispose.bind(handle);
      handle.dispose = () => { previews.delete(handle); op.signal?.removeEventListener('abort', handle.dispose); dispose(); };
      if (op.signal?.aborted) handle.dispose(); else op.signal?.addEventListener('abort', handle.dispose, { once: true });
      return handle;
    },
    dispose() {
      if (disposed) return;
      disposed = true; loader.abort();
      for (const controller of pending) controller.abort();
      for (const preview of [...previews]) preview.dispose();
      for (const session of [...sessions]) session.close();
      handoffs.cancelDocument();
    },
  };
  return api;
}
