import { mathVocabularyLabels, updateMathRegions, type FormulaDocument, type FormulaHandoffs, type MathAlternative, type MathResult, type RecognitionInk } from '@inkcommons/core';
import type { Attachment, CallOptions, DefiniteFailure, FormulaEditResult, InkContext, InkHost, ReadResult } from '../host';
import { canonicalLatex } from './latex';
import { canonicalMathml } from './mathml';
import { mountFormulaPreview, type FormulaPreviewHandle, type FormulaPreviewOptions } from './preview';

export interface FormulaInk { readonly trace: number; readonly start: number; readonly end: number }
export interface FormulaReadingSymbol {
  readonly index: number;
  /** The label shown, corrected or not. */
  readonly label: string;
  /** The recogniser's label. */
  readonly original: string;
  readonly score: number;
  readonly alternatives: readonly MathAlternative[];
  /** Document trace ordinals and point ranges. */
  readonly ink: readonly FormulaInk[];
  readonly corrected: boolean;
}
export interface FormulaReading {
  readonly candidate: number;
  readonly candidates: number;
  readonly latex: string;
  /**
   * Presentation MathML with `data-symbol` attributes: the recogniser's for an uncorrected
   * candidate, rebuilt as the recogniser writes it after a correction. Absent when the candidate's
   * own MathML does not rebuild from its graph, or when the corrected symbols would no longer be
   * numbered in reading order.
   */
  readonly mathml?: string;
  readonly corrected: boolean;
  readonly symbols: readonly FormulaReadingSymbol[];
  /** Ink of the region that no symbol explains. Keep it visible. */
  readonly unassigned: readonly FormulaInk[];
}
/**
 * `label`: not a label of the result's vocabulary, or not a symbol of the candidate.
 * `layout`: the corrected graph is not a valid layout. `unavailable`: this candidate's graph does
 * not rebuild to its own LaTeX, so a corrected LaTeX cannot be trusted. `closed`: the session ended.
 */
export type FormulaChange = { status: 'changed'; reading: FormulaReading } | { status: 'invalid'; reason: 'label' | 'layout' | 'unavailable' | 'closed' };

export interface FormulaSession {
  /** Trace ordinals of the region, in recogniser input order. */
  readonly strokes: readonly number[];
  /** The complete snapshot, every candidate and alternative included. Never changed. */
  readonly result: MathResult;
  /** `stored`: read from the drawing's maths annotation; `recognized`: read now, kept in memory only. */
  readonly origin: 'stored' | 'recognized';
  readonly closed: boolean;
  reading(): FormulaReading;
  select(candidate: number): FormulaChange;
  /** Replace the label of one symbol of the selected candidate, or restore it with its original label. */
  correct(symbol: number, label: string): FormulaChange;
  /** Undo the last selection or correction. */
  undo(): FormulaChange | null;
  /** Hand the current reading to the host equation editor and insert the confirmed equation once. */
  edit(options?: { signal?: AbortSignal }): Promise<FormulaEditResult>;
  mount(container: HTMLElement, options?: FormulaPreviewOptions): FormulaPreviewHandle;
  /** Cancel any open hand-off and drop the reading. */
  close(): void;
  /** Notified after every change and when the session closes. */
  subscribe(listener: () => void): () => void;
}

interface State { candidate: number; corrections: ReadonlyMap<number, string> }

export interface SessionDeps {
  host: InkHost;
  context: InkContext;
  occurrence: unknown;
  attachment: Attachment;
  source: string;
  strokes: readonly number[];
  result: MathResult;
  origin: 'stored' | 'recognized';
  ink: RecognitionInk;
  handoffs: FormulaHandoffs;
  /** Stable key of vault, note, occurrence and attachment. */
  document(attachment: Attachment): string;
  /** Changes on every ink edit of this occurrence known to the plugin. */
  revision(): string;
  /** Record a change of the drawing seen when it is read again. */
  changed(): void;
  validate(call: CallOptions): Promise<DefiniteFailure | null>;
  read(call: CallOptions): Promise<ReadResult | DefiniteFailure | { status: 'unsupported' }>;
  acquire(signal?: AbortSignal): { signal: AbortSignal; done(): void };
  /** The session's lifetime: aborted on navigation, plugin disposal or by the host. */
  signal: AbortSignal;
  onClose(): void;
}

const textError = (error: unknown): string => error instanceof Error ? error.message : String(error);

export function createFormulaSession(deps: SessionDeps): FormulaSession {
  const { result, strokes, handoffs } = deps;
  const labels = mathVocabularyLabels(result.vocabulary) ?? [];
  const listeners = new Set<() => void>();
  const history: State[] = [];
  let state: State = { candidate: 0, corrections: new Map() };
  let closed = false;
  let open: string | null = null;
  let busy = false;
  const notify = () => { for (const listener of [...listeners]) { try { listener(); } catch { /* A view cannot break the session. */ } } };
  const cancelOpen = () => { if (open) { handoffs.cancel(open); open = null; } };
  const close = () => {
    if (closed) return;
    closed = true; cancelOpen(); deps.signal.removeEventListener('abort', close); deps.onClose(); notify(); listeners.clear();
  };
  if (deps.signal.aborted) closed = true; else deps.signal.addEventListener('abort', close, { once: true });

  // Only trust a rebuilt LaTeX when the uncorrected graph rebuilds to the recogniser's own.
  const rebuilds = (index: number) => {
    const candidate = result.candidates[index];
    return canonicalLatex(candidate.symbols.map(x => x.label), candidate.relations) === candidate.latex;
  };
  const latexOf = (s: State): string | null => {
    const candidate = result.candidates[s.candidate];
    if (!s.corrections.size) return candidate.latex;
    if (!rebuilds(s.candidate)) return null;
    return canonicalLatex(candidate.symbols.map((x, i) => s.corrections.get(i) ?? x.label), candidate.relations);
  };
  // The same check for MathML: the rebuilt `data-symbol` numbering is then the recogniser's.
  const mathmlRebuilds = (index: number) => {
    const candidate = result.candidates[index];
    return canonicalMathml(candidate.symbols.map(x => x.label), candidate.relations) === candidate.mathml;
  };
  const mathmlOf = (s: State): string | undefined => {
    const candidate = result.candidates[s.candidate];
    if (!s.corrections.size) return candidate.mathml;
    if (!mathmlRebuilds(s.candidate)) return undefined;
    return canonicalMathml(candidate.symbols.map((x, i) => s.corrections.get(i) ?? x.label), candidate.relations) ?? undefined;
  };
  const ink = (ranges: readonly { stroke: number; start: number; end: number }[]) => Object.freeze(ranges.map(r => Object.freeze({ trace: strokes[r.stroke], start: r.start, end: r.end })));
  // A state is never changed, only replaced: its reading is built once.
  let cached: { state: State; reading: FormulaReading } | null = null;
  const reading = (): FormulaReading => {
    if (cached?.state !== state) cached = { state, reading: build(state) };
    return cached.reading;
  };
  const build = (state: State): FormulaReading => {
    const candidate = result.candidates[state.candidate];
    const corrected = state.corrections.size > 0, mathml = mathmlOf(state);
    return Object.freeze({
      candidate: state.candidate, candidates: result.candidates.length, latex: latexOf(state)!, corrected,
      ...(mathml === undefined ? {} : { mathml }),
      symbols: Object.freeze(candidate.symbols.map((symbol, index) => Object.freeze({
        index, label: state.corrections.get(index) ?? symbol.label, original: symbol.label, score: symbol.score,
        alternatives: symbol.alternatives, ink: ink(symbol.ink), corrected: state.corrections.has(index),
      }))),
      unassigned: ink(candidate.unassigned),
    });
  };
  const apply = (next: State): FormulaChange => {
    if (closed) return { status: 'invalid', reason: 'closed' };
    if (next.corrections.size && !rebuilds(next.candidate)) return { status: 'invalid', reason: 'unavailable' };
    if (latexOf(next) === null) return { status: 'invalid', reason: 'layout' };
    // An editor showing the previous reading must not insert it.
    cancelOpen();
    history.push(state); state = next; notify();
    return { status: 'changed', reading: reading() };
  };

  const current = async (call: CallOptions): Promise<{ status: 'current'; document: FormulaDocument; attachment: Attachment } | { status: 'stale'; reason: 'revision' | 'document' } | DefiniteFailure | { status: 'unsupported' }> => {
    const invalid = await deps.validate(call); if (invalid) return invalid;
    const input = await deps.read(call); if (input.status !== 'read') return input;
    if (input.content !== deps.source) deps.changed();
    let source = input.content;
    if (deps.origin === 'recognized') {
      // The reading lives in memory only; lay it over the current drawing as it was laid over the original.
      try { source = updateMathRegions(input.content, [{ strokes, result }]); } catch { /* The region check rejects it. */ }
    }
    return { status: 'current', attachment: input.attachment, document: { document: deps.document(input.attachment), revision: deps.revision(), source } };
  };

  // The revision of the drawing the reading was made from.
  const revision = deps.revision();
  const edit = async (options: { signal?: AbortSignal } = {}): Promise<FormulaEditResult> => {
    const formula = deps.host.formula;
    if (!formula?.editFormula || !formula.insertFormulaConditionally) return { status: 'unsupported' };
    if (closed) return { status: 'stale', reason: 'cancelled' };
    if (busy) return { status: 'conflict', message: 'The equation editor is already open for this formula.' };
    busy = true;
    const lease = deps.acquire(options.signal);
    const stop = () => lease.signal.aborted || closed;
    const ended = (result: FormulaEditResult): FormulaEditResult => { if (result.status !== 'cancelled' || closed) close(); return result; };
    try {
      if (stop()) return { status: 'cancelled' };
      const before = await current(lease);
      if (stop()) return { status: 'cancelled' };
      if (before.status !== 'current') return ended(before);
      // The drawing changed after it was read: the reading is stale.
      if (before.document.revision !== revision) return ended({ status: 'stale', reason: 'revision' });
      const s = state, latex = latexOf(s)!;
      let handoff;
      try {
        handoff = handoffs.open(before.document, {
          strokes, candidate: s.candidate,
          corrections: [...s.corrections].map(([symbol, label]) => ({ symbol, label })),
          ...(s.corrections.size ? { latex } : {}),
        });
      } catch { return ended({ status: 'stale', reason: 'region' }); }
      open = handoff.id;
      let answer: { status: 'confirmed'; latex: string } | { status: 'cancelled' };
      try { answer = await formula.editFormula(deps.context, handoff, lease); }
      catch (error) { if (open === handoff.id) cancelOpen(); return stop() ? ended({ status: 'cancelled' }) : { status: 'failed', message: textError(error) }; }
      if (open !== handoff.id) return ended({ status: 'stale', reason: closed ? 'cancelled' : 'superseded' });
      if (answer.status !== 'confirmed' || stop()) { cancelOpen(); return { status: 'cancelled' }; }
      const after = await current(lease);
      if (open !== handoff.id) return ended({ status: 'stale', reason: closed ? 'cancelled' : 'superseded' });
      open = null;
      if (after.status !== 'current') {
        handoffs.cancel(handoff.id);
        return ended(after.status === 'stale' ? after : after.status === 'cancelled' ? { status: 'stale', reason: 'cancelled' } : after);
      }
      if (stop()) { handoffs.cancel(handoff.id); return ended({ status: 'stale', reason: 'cancelled' }); }
      const done = handoffs.complete(handoff.id, answer.latex, after.document, formula.sameLayout ? { sameLayout: (a, b) => formula.sameLayout!(a, b) } : {});
      if (done.status === 'rejected') return ended({ status: 'stale', reason: done.reason });
      // Dispatched once. The hand-off is settled, so nothing can insert it again.
      try {
        const inserted = await formula.insertFormulaConditionally(deps.context, { occurrenceToken: deps.occurrence, attachment: deps.attachment, formula: done.formula }, lease);
        if (inserted.status === 'inserted') return ended({ status: 'inserted', formula: done.formula });
        if (inserted.status === 'unknown') return ended({ status: 'unknown', operation: 'insert-formula', formula: done.formula, path: inserted.path, message: inserted.message });
        return ended(inserted.status === 'cancelled' ? { status: 'stale', reason: 'cancelled' } : inserted);
      } catch (error) { return ended({ status: 'unknown', operation: 'insert-formula', formula: done.formula, message: textError(error) }); }
    } finally { busy = false; lease.done(); }
  };

  const session: FormulaSession = {
    strokes, result, origin: deps.origin,
    get closed() { return closed; },
    reading,
    select(candidate) {
      if (!Number.isInteger(candidate) || !result.candidates[candidate]) return { status: 'invalid', reason: 'label' };
      return apply({ candidate, corrections: new Map() });
    },
    correct(symbol, label) {
      const candidate = result.candidates[state.candidate];
      if (!Number.isInteger(symbol) || !candidate.symbols[symbol] || !labels.includes(label)) return { status: 'invalid', reason: 'label' };
      const corrections = new Map(state.corrections);
      if (candidate.symbols[symbol].label === label) corrections.delete(symbol); else corrections.set(symbol, label);
      return apply({ candidate: state.candidate, corrections });
    },
    undo() {
      if (closed || !history.length) return null;
      cancelOpen();
      state = history.pop()!; notify();
      return { status: 'changed', reading: reading() };
    },
    edit,
    mount(container, options = {}) { return mountFormulaPreview(session, deps.host, deps.ink, container, options); },
    close,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
  };
  return session;
}
