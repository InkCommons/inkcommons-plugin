// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import { updateMathRegions, type MathRelation, type MathResult } from '@inkcommons/core';
import { createInkCommonsPlugin } from '../src/plugin';
import { readFileSync } from 'node:fs';
import { canonicalLatex } from '../src/formula/latex';
import { canonicalMathml } from '../src/formula/mathml';
import { strokesInLoop } from '../src/formula/select';
import { MATH_PREVIEW_M8_17B, formulaArtifacts, type FormulaArtifact, type FormulaModel } from '../src/formula/model';
import type { Attachment, FormulaHost, InkContext, InkHost } from '../src/host';

// Synthetic ink only: straight segments with distinctive coordinates, so a leak would be visible.
const segment = (x: number, y: number, dx: number, dy: number, t: number) => [0, 1, 2].map(i => `${(x + dx * i / 2).toFixed(3)} ${(y + dy * i / 2).toFixed(3)} ${t + i * 10} 0.5`).join(', ');
const traces = Array.from({ length: 10 }, (_, i) => segment(101.125 + 20 * (i % 5), 7.375 + 40 * Math.floor(i / 5), 9, 9, 100 * i));
const plain = `<ink xmlns="http://www.w3.org/2003/InkML"><traceFormat><channel name="X" type="decimal"/><channel name="Y" type="decimal"/><channel name="T" type="integer"/><channel name="F" type="decimal"/></traceFormat>${traces.map(t => `<trace>${t}</trace>`).join('')}</ink>`;
const leaks = (value: unknown) => /101\.125|7\.375/.test(JSON.stringify(value, (_k, v) => v instanceof Element || v instanceof Document ? '[node]' : v));

const MATHML = '<math xmlns="http://www.w3.org/1998/Math/MathML"><mi>x</mi></math>';
type Spec = { labels: string[]; relations: [number, number, MathRelation['relation']][]; latex?: string; mathml?: string; alternatives?: Record<number, string[]> };
/** One symbol per stroke, every point assigned. */
function reading(specs: Spec[], vocabulary = 'inkcommons-math/1', model = MATH_PREVIEW_M8_17B.model): MathResult {
  return {
    kind: 'math', version: 1, vocabulary, partial: false, model: { ...model },
    candidates: specs.map((spec, c) => ({
      score: 0.9 - c * 0.1,
      symbols: spec.labels.map((label, i) => ({ label, score: 0.9, ink: [{ stroke: i, start: 0, end: 3 }], alternatives: (spec.alternatives?.[i] ?? []).map((l, k) => ({ label: l, score: 0.05 - k * 0.01 })) })),
      relations: spec.relations.map(([parent, child, relation]) => ({ parent, child, relation })),
      latex: spec.latex ?? canonicalLatex(spec.labels, spec.relations.map(([parent, child, relation]) => ({ parent, child, relation })))!,
      mathml: spec.mathml ?? MATHML, unassigned: [],
    })),
  };
}
const aPlusB = (): Spec => ({ labels: ['a', '+', 'b'], relations: [[0, 1, 'Right'], [1, 2, 'Right']], alternatives: { 0: ['\\alpha'], 2: ['6', 'h'] } });
const fraction = (): Spec => ({ labels: ['-', '1', '2'], relations: [[0, 1, 'Above'], [0, 2, 'Below']] });
/** The same reading with the MathML the recogniser writes for it. */
const written = (spec: Spec): Spec => ({ ...spec, mathml: canonicalMathml(spec.labels, spec.relations.map(([parent, child, relation]) => ({ parent, child, relation })))! });
const M = (body: string) => `<math xmlns="http://www.w3.org/1998/Math/MathML">${body}</math>`;
/** A host renderer that shows the MathML as it is, in the preview's document. */
const mathmlRenderer = () => vi.fn(async (input: { latex: string; mathml?: string; document: Document }) => {
  if (!input.mathml) { const span = input.document.createElement('span'); span.textContent = input.latex; return { status: 'rendered' as const, element: span }; }
  const parsed = new DOMParser().parseFromString(input.mathml, 'application/xml').documentElement;
  return { status: 'rendered' as const, element: input.document.importNode(parsed, true) };
});
const pointer = (target: Element, type: string, init: MouseEventInit = {}) => target.dispatchEvent(new (globalThis.PointerEvent ?? MouseEvent)(type, { bubbles: true, cancelable: true, button: 0, ...init }));
const key = (target: Element, k: string, init: KeyboardEventInit = {}) => target.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...init }));

// Synthetic artifacts with their own digests, in place of the real files.
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');
const bytesOf = (name: string) => new TextEncoder().encode(`synthetic ${name}`);
const synthetic = (name: FormulaArtifact['name']): FormulaArtifact => { const b = bytesOf(name); return { name, path: `${name}.bin`, url: `https://example.invalid/${name}`, sha256: sha(b), bytes: b.byteLength }; };
const model: FormulaModel = {
  ...MATH_PREVIEW_M8_17B,
  module: synthetic('module'), pairs: synthetic('pairs'), pairsAlphabet: synthetic('pairsAlphabet'), context: synthetic('context'), contextAlphabet: synthetic('contextAlphabet'),
  prior: { artifact: synthetic('prior'), weight: 0.25 },
};

const ctx: InkContext = { vaultId: 'v', epoch: { generation: 1 }, noteId: 'n', noteRevision: { version: 3 }, selectionToken: { opaque: true } };
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

function fixture(options: { source?: string; formula?: Partial<FormulaHost> | false; recognize?: (strokes: unknown[]) => unknown } = {}) {
  let content = options.source ?? plain;
  let revision = 1;
  const attachment = (): Attachment => ({ id: 'a', path: 'ink/formula.inkml', revision: { etag: revision }, format: 'inkml' });
  const recognize = vi.fn(async (strokes: unknown[]) => options.recognize ? options.recognize(strokes)
    : strokes.length === 3 ? reading([aPlusB(), { labels: ['a', 't', 'b'], relations: [[0, 1, 'Right'], [1, 2, 'Right']] }])
      : reading([{ labels: strokes.map(() => 'x'), relations: strokes.slice(1).map((_, i) => [i, i + 1, 'Right'] as [number, number, 'Right']) }]));
  const runtime = vi.fn(async () => ({ recognize }));
  const formula: FormulaHost = {
    model,
    readArtifact: vi.fn(async (artifact: FormulaArtifact) => bytesOf(artifact.name)),
    editFormula: vi.fn(async (_c, handoff) => ({ status: 'confirmed' as const, latex: handoff.latex })),
    insertFormulaConditionally: vi.fn(async () => ({ status: 'inserted' as const })),
    reportResult: vi.fn(),
    ...(options.formula || {}),
  };
  const host: InkHost = {
    reportResult: vi.fn(),
    editorContainer: () => document.createElement('div'),
    validateContext: vi.fn(async () => ({ status: 'valid' as const })),
    createAttachmentConditionally: vi.fn(async () => ({ status: 'created' as const, attachment: attachment() })),
    insertReferenceConditionally: vi.fn(async () => ({ status: 'inserted' as const, occurrenceToken: 'occ' })),
    readAttachment: vi.fn(async () => ({ status: 'read' as const, attachment: attachment(), content })),
    replaceAttachmentConditionally: vi.fn(async (_c, input) => { content = input.content; revision++; return { status: 'saved' as const, attachment: attachment() }; }),
    ...(options.formula === false ? {} : { formula }),
  };
  const editor = { edit: vi.fn(async () => ({ status: 'unchanged' } as const)) };
  const plugin = createInkCommonsPlugin(host, { editor, formulaRuntime: runtime });
  return { host, formula, editor, plugin, runtime, recognize, setContent: (next: string) => { content = next; revision++; } };
}
async function open(f: ReturnType<typeof fixture>, occurrence: unknown = 'occ', options = {}) {
  const read = await f.plugin.readFormula(ctx, occurrence, options);
  if (read.status !== 'ready') throw new Error(`Expected a session, got ${JSON.stringify(read)}`);
  return read.session;
}
afterEach(() => { vi.unstubAllGlobals(); document.body.replaceChildren(); });

describe('existing hosts', () => {
  it('work without the formula capability and never load a model', async () => {
    const f = fixture({ formula: false });
    expect(await f.plugin.readFormula(ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'capability' });
    expect(await f.plugin.create(ctx)).toMatchObject({ status: 'created' });
    expect(await f.plugin.edit(ctx, 'occ')).toEqual({ status: 'unchanged' });
    const container = document.createElement('div');
    const preview = f.plugin.mountPreview(container, ctx, 'occ');
    expect((await preview.ready).status).toBe('ready');
    expect(container.querySelector('.inkcommons-formula')).toBeNull();
    expect(f.runtime).not.toHaveBeenCalled();
    f.plugin.dispose();
  });
  it('do not get an experimental model by default', () => {
    expect(MATH_PREVIEW_M8_17B.experimental).toBe(true);
    const f = fixture({ formula: false });
    expect(f.host.formula).toBeUndefined();
  });
});

describe('loading on demand', () => {
  it('pins the M8.17b preview files the recognition demo loads', () => {
    expect(MATH_PREVIEW_M8_17B.model).toEqual({ id: 'inkcommons-math-stroke-model', version: 'm8.17b-2026-12-26' });
    expect(MATH_PREVIEW_M8_17B.vocabulary).toBe('inkcommons-math/1');
    expect(MATH_PREVIEW_M8_17B.prior?.weight).toBe(0.25);
    expect(formulaArtifacts(MATH_PREVIEW_M8_17B).map(a => [a.path, a.sha256.slice(0, 8), a.bytes])).toEqual([
      ['math.wasm', 'f46a91cb', 776_082], ['pairs.safetensors', '31b73ab5', 348_888], ['pairs.alphabet.txt', '548ed5d1', 83],
      ['context.safetensors', '7ee3564d', 500_864], ['context.alphabet.txt', '446ad698', 385], ['latex-prior.tsv', '8ef33c4a', 88_565],
    ]);
    expect(formulaArtifacts(MATH_PREVIEW_M8_17B).every(a => a.url.startsWith('https://') && a.url.endsWith(a.path))).toBe(true);
  });
  it('reads verified artifacts on first use only, once for concurrent readers', async () => {
    const f = fixture();
    expect(f.formula.readArtifact).not.toHaveBeenCalled();
    const [one, two] = await Promise.all([f.plugin.readFormula(ctx, 'occ'), f.plugin.readFormula(ctx, 'other')]);
    expect(one.status).toBe('ready'); expect(two.status).toBe('ready');
    expect(f.runtime).toHaveBeenCalledOnce();
    expect(vi.mocked(f.formula.readArtifact).mock.calls.map(c => c[0].name)).toEqual(['module', 'pairs', 'pairsAlphabet', 'context', 'contextAlphabet', 'prior']);
    const [module, files] = f.runtime.mock.calls[0] as unknown as [Uint8Array, Record<string, unknown>];
    expect(new TextDecoder().decode(module)).toBe('synthetic module');
    expect(files).toMatchObject({ model: MATH_PREVIEW_M8_17B.model, priorWeight: 0.25 });
    await f.plugin.readFormula(ctx, 'occ');
    expect(f.runtime).toHaveBeenCalledOnce();
  });
  it('leaves the prior out when the host turns it off', async () => {
    const f = fixture({ formula: { prior: false } });
    await open(f);
    expect(vi.mocked(f.formula.readArtifact).mock.calls.map(c => c[0].name)).not.toContain('prior');
    const files = (f.runtime.mock.calls[0] as unknown as [Uint8Array, object])[1];
    expect(files).not.toHaveProperty('prior'); expect(files).not.toHaveProperty('priorWeight');
  });
  it('refuses an artifact that does not match its digest and keeps drawing available', async () => {
    const f = fixture({ formula: { readArtifact: vi.fn(async (a: FormulaArtifact) => a.name === 'context' ? new TextEncoder().encode('other bytes') : bytesOf(a.name)) } });
    expect(await f.plugin.readFormula(ctx, 'occ')).toMatchObject({ status: 'unavailable', reason: 'digest', artifact: 'context.bin' });
    expect(f.runtime).not.toHaveBeenCalled();
    expect(await f.plugin.edit(ctx, 'occ')).toEqual({ status: 'unchanged' });
  });
  it('reports a missing model offline, keeps drawing available and lets the writer try again later', async () => {
    let online = false;
    const f = fixture({ formula: { readArtifact: vi.fn(async (a: FormulaArtifact) => { if (!online) throw new Error('offline'); return bytesOf(a.name); }) } });
    expect(await f.plugin.readFormula(ctx, 'occ')).toMatchObject({ status: 'unavailable', reason: 'missing', artifact: 'module.bin' });
    expect(await f.plugin.create(ctx)).toMatchObject({ status: 'created' });
    const container = document.createElement('div');
    expect((await f.plugin.mountPreview(container, ctx, 'occ').ready).status).toBe('ready');
    online = true;
    expect((await f.plugin.readFormula(ctx, 'occ')).status).toBe('ready');
  });
  it('reports a module that cannot start', async () => {
    const f = fixture();
    f.runtime.mockRejectedValueOnce(new Error('no WebAssembly'));
    expect(await f.plugin.readFormula(ctx, 'occ')).toMatchObject({ status: 'unavailable', reason: 'module', message: 'no WebAssembly' });
  });
  it('reopens a stored region without loading the model', async () => {
    const source = updateMathRegions(plain, [{ strokes: [0, 1, 2], result: reading([aPlusB()]) }]);
    const f = fixture({ source, formula: { readArtifact: vi.fn(async () => { throw new Error('offline'); }) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.origin).toBe('stored');
    expect(session.reading().latex).toBe('a + b');
    expect(f.formula.readArtifact).not.toHaveBeenCalled();
  });
});

describe('reading', () => {
  it('keeps the source strokes and every alternative', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [5, 6, 7], maxCandidates: 3 });
    expect(f.recognize.mock.calls[0][0]).toHaveLength(3);
    expect(f.recognize.mock.calls[0][1]).toMatchObject({ maxCandidates: 3 });
    expect(session.strokes).toEqual([5, 6, 7]);
    expect(session.result.candidates).toHaveLength(2);
    expect(Object.isFrozen(session.result.candidates[0].symbols[2].alternatives)).toBe(true);
    const r = session.reading();
    expect(r.symbols.map(s => [s.label, s.ink])).toEqual([['a', [{ trace: 5, start: 0, end: 3 }]], ['+', [{ trace: 6, start: 0, end: 3 }]], ['b', [{ trace: 7, start: 0, end: 3 }]]]);
    expect(r.symbols[2].alternatives.map(a => a.label)).toEqual(['6', 'h']);
    expect(r.mathml).toBe(MATHML);
  });
  it('refuses strokes that are not traces of the drawing or overlap a stored region', async () => {
    const source = updateMathRegions(plain, [{ strokes: [0, 1, 2], result: reading([aPlusB()]) }]);
    const f = fixture({ source });
    for (const strokes of [[], [1, 1], [99], [0.5], [2, 3, 4]]) expect(await f.plugin.readFormula(ctx, 'occ', { strokes })).toEqual({ status: 'unsupported', reason: 'strokes' });
    expect(f.recognize).not.toHaveBeenCalled();
  });
  it('refuses an SVG drawing', async () => {
    const f = fixture({ source: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' });
    expect(await f.plugin.readFormula(ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'format' });
  });
  it('drops a reading that arrives after cancellation', async () => {
    const pending = deferred<unknown>();
    const f = fixture({ recognize: () => pending.promise });
    const controller = new AbortController();
    const read = f.plugin.readFormula(ctx, 'occ', { strokes: [0, 1, 2], signal: controller.signal });
    await vi.waitFor(() => expect(f.recognize).toHaveBeenCalled());
    controller.abort(); pending.resolve(reading([aPlusB()]));
    expect(await read).toEqual({ status: 'cancelled' });
  });
  it('drops a reading of ink edited while it was read', async () => {
    const pending = deferred<unknown>();
    const f = fixture({ recognize: () => pending.promise });
    vi.mocked(f.editor.edit).mockResolvedValueOnce({ status: 'saved', text: plain.replace('101.125', '101.5') } as never);
    const read = f.plugin.readFormula(ctx, 'occ', { strokes: [0, 1, 2] });
    await vi.waitFor(() => expect(f.recognize).toHaveBeenCalled());
    expect((await f.plugin.edit(ctx, 'occ')).status).toBe('saved');
    pending.resolve(reading([aPlusB()]));
    expect(await read).toEqual({ status: 'conflict' });
  });
  it('rejects a result from another model and checks the format', async () => {
    const other = fixture({ recognize: () => reading([aPlusB()], 'inkcommons-math/1', { id: 'other', version: '1' }) });
    expect(await other.plugin.readFormula(ctx, 'occ', { strokes: [0, 1, 2] })).toMatchObject({ status: 'failed' });
    const broken = fixture({ recognize: () => ({ kind: 'math' }) });
    expect(await broken.plugin.readFormula(ctx, 'occ', { strokes: [0, 1, 2] })).toMatchObject({ status: 'failed' });
  });
});

describe('unsupported vocabulary', () => {
  it('keeps a stored region in an unknown vocabulary opaque', async () => {
    const regions = JSON.stringify({ version: 1, regions: [{ strokes: [0], truth: null, result: { ...reading([{ labels: ['\\later'], relations: [], latex: '\\later' }], 'inkcommons-math/9') } }] });
    const source = plain.replace('<traceFormat>', `<annotation type="inkcommons-math" encoding="application/json">${regions.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</annotation><traceFormat>`);
    const f = fixture({ source });
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: [0] })).toEqual({ status: 'unsupported', reason: 'vocabulary' });
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: [0, 1] })).toEqual({ status: 'unsupported', reason: 'strokes' });
  });
  it('does not load a model whose vocabulary the host cannot render', async () => {
    const f = fixture({ formula: { vocabularies: ['inkcommons-math/9'] } });
    expect(await f.plugin.readFormula(ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'vocabulary' });
    expect(f.formula.readArtifact).not.toHaveBeenCalled();
  });
  it('never maps a new reading in a later vocabulary to known symbols', async () => {
    const f = fixture({ recognize: () => reading([{ labels: ['\\later', 'b', 'c'], relations: [[0, 1, 'Right'], [1, 2, 'Right']], latex: '\\later b c' }], 'inkcommons-math/9') });
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: [0, 1, 2] })).toEqual({ status: 'unsupported', reason: 'vocabulary' });
  });
  it('refuses a later maths annotation without rewriting it', async () => {
    const source = plain.replace('<traceFormat>', '<annotation type="inkcommons-math" encoding="application/json">{"version":2,"regions":[]}</annotation><traceFormat>');
    const f = fixture({ source });
    expect(await f.plugin.readFormula(ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'annotation' });
    expect(f.host.replaceAttachmentConditionally).not.toHaveBeenCalled();
  });
});

describe('correction and undo', () => {
  it('corrects one symbol through the graph and hands off the rebuilt LaTeX', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const change = session.correct(2, '6');
    expect(change).toMatchObject({ status: 'changed', reading: { latex: 'a + 6', corrected: true } });
    expect(change.status === 'changed' && change.reading.mathml).toBeUndefined();
    expect(change.status === 'changed' && change.reading.symbols[2]).toMatchObject({ label: '6', original: 'b', corrected: true });
    const result = await session.edit();
    expect(result).toMatchObject({ status: 'inserted', formula: { kind: 'math-edit', latex: 'a + 6', origin: 'corrected' } });
    const handoff = vi.mocked(f.formula.editFormula!).mock.calls[0][1];
    expect(handoff).toMatchObject({ strokes: [0, 1, 2], corrections: [{ symbol: 2, label: '6' }], latex: 'a + 6', vocabulary: 'inkcommons-math/1' });
    expect(result.status === 'inserted' && result.formula.symbols.map(s => [s.label, s.ink[0].trace])).toEqual([['a', 0], ['+', 1], ['6', 2]]);
  });
  it('refuses labels outside the vocabulary and corrections that break the layout', async () => {
    const f = fixture({ recognize: () => reading([fraction()]) });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.reading().latex).toBe('\\frac { 1 } { 2 }');
    expect(session.correct(1, '\\later')).toEqual({ status: 'invalid', reason: 'label' });
    expect(session.correct(9, '3')).toEqual({ status: 'invalid', reason: 'label' });
    expect(session.correct(0, '+')).toEqual({ status: 'invalid', reason: 'layout' });
    expect(session.correct(2, '3')).toMatchObject({ status: 'changed', reading: { latex: '\\frac { 1 } { 3 }' } });
  });
  it('does not correct a candidate whose graph does not rebuild to its own LaTeX', async () => {
    const f = fixture({ recognize: () => reading([{ ...aPlusB(), latex: 'a+b' }]) });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.correct(2, '6')).toEqual({ status: 'invalid', reason: 'unavailable' });
  });
  it('undoes corrections and candidate changes in order', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    session.correct(0, '\\alpha'); session.select(1);
    expect(session.reading()).toMatchObject({ candidate: 1, latex: 'a t b', corrected: false });
    expect(session.undo()).toMatchObject({ reading: { candidate: 0, latex: '\\alpha + b' } });
    expect(session.undo()).toMatchObject({ reading: { latex: 'a + b', corrected: false } });
    expect(session.undo()).toBeNull();
  });
  it('restores a symbol by correcting it back to its original label', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    session.correct(2, 'h');
    expect(session.correct(2, 'b')).toMatchObject({ reading: { latex: 'a + b', corrected: false, mathml: MATHML } });
  });
  it('drops a hand-off when the writer undoes a correction while the editor is open', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    session.correct(2, '6');
    const result = session.edit();
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    session.undo();
    answer.resolve({ status: 'confirmed', latex: 'a + 6' });
    expect(await result).toEqual({ status: 'stale', reason: 'superseded' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
});

describe('equation editor hand-off', () => {
  it('binds the selected proposal to the occurrence, the attachment read and the region', async () => {
    const f = fixture();
    const occurrence = { token: 'second occurrence' };
    const session = await open(f, occurrence, { strokes: [0, 1, 2] });
    session.select(1);
    const result = await session.edit();
    expect(result).toMatchObject({ status: 'inserted', formula: { latex: 'a t b', origin: 'recognition' } });
    const [context, input] = vi.mocked(f.formula.insertFormulaConditionally!).mock.calls[0];
    expect(context).toBe(ctx);
    expect(input.occurrenceToken).toBe(occurrence);
    expect(input.attachment.revision).toEqual({ etag: 1 });
    expect(input.formula.from).toMatchObject({ strokes: [0, 1, 2], candidate: 1 });
  });
  it('keeps two identical readings of one drawing apart', async () => {
    const f = fixture();
    const first = await open(f, 'occ', { strokes: [0, 1, 2] });
    const second = await open(f, 'occ', { strokes: [5, 6, 7] });
    expect(first.reading().latex).toBe(second.reading().latex);
    const result = await second.edit();
    expect(result.status === 'inserted' && result.formula.symbols.flatMap(s => s.ink.map(i => i.trace))).toEqual([5, 6, 7]);
    expect(vi.mocked(f.formula.editFormula!).mock.calls[0][1].strokes).toEqual([5, 6, 7]);
    expect((await first.edit()).status).toBe('inserted');
  });
  it('keeps two occurrences of one drawing apart', async () => {
    const f = fixture();
    const one = await open(f, 'occ-1', { strokes: [0, 1, 2] });
    const two = await open(f, 'occ-2', { strokes: [0, 1, 2] });
    await two.edit();
    expect(vi.mocked(f.formula.insertFormulaConditionally!).mock.calls[0][1].occurrenceToken).toBe('occ-2');
    expect(one.closed).toBe(false);
    expect((await one.edit()).status).toBe('inserted');
    expect(vi.mocked(f.formula.insertFormulaConditionally!).mock.calls[1][1].occurrenceToken).toBe('occ-1');
  });
  it('cancels without inserting and lets the writer open the editor again', async () => {
    const f = fixture();
    vi.mocked(f.formula.editFormula!).mockResolvedValueOnce({ status: 'cancelled' });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toEqual({ status: 'cancelled' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
    expect(session.closed).toBe(false);
    expect((await session.edit()).status).toBe('inserted');
  });
  it('drops the result when the editor loses focus and the host aborts', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const controller = new AbortController();
    const result = session.edit({ signal: controller.signal });
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    controller.abort(); answer.resolve({ status: 'confirmed', latex: 'a + b' });
    expect(await result).toEqual({ status: 'cancelled' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
  it('drops the result after navigation ends the session', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const navigation = new AbortController();
    const session = await open(f, 'occ', { strokes: [0, 1, 2], signal: navigation.signal });
    const result = session.edit();
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    navigation.abort(); answer.resolve({ status: 'confirmed', latex: 'a + b' });
    expect(await result).toEqual({ status: 'stale', reason: 'cancelled' });
    expect(session.closed).toBe(true);
    expect(await session.edit()).toEqual({ status: 'stale', reason: 'cancelled' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
  it('drops the result after the plugin is disposed', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const result = session.edit();
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    f.plugin.dispose(); answer.resolve({ status: 'confirmed', latex: 'a + b' });
    expect((await result).status).toMatch(/cancelled|stale/);
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
  it('drops the result after an ink edit, even one that restores the same ink', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const result = session.edit();
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    vi.mocked(f.editor.edit).mockResolvedValueOnce({ status: 'saved', text: plain.replace('101.125', '101.5') } as never).mockResolvedValueOnce({ status: 'saved', text: plain } as never);
    await f.plugin.edit(ctx, 'occ'); await f.plugin.edit(ctx, 'occ');
    answer.resolve({ status: 'confirmed', latex: 'a + b' });
    expect(await result).toEqual({ status: 'stale', reason: 'revision' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
  it('drops the result when the drawing changed outside the plugin', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    f.setContent(plain.replace('101.125', '101.25'));
    expect(await session.edit()).toEqual({ status: 'stale', reason: 'revision' });
    expect(f.formula.editFormula).not.toHaveBeenCalled();
  });
  it('drops the result after a note undo or a vault change reported by the host', async () => {
    const answer = deferred<{ status: 'confirmed'; latex: string }>();
    const f = fixture({ formula: { editFormula: vi.fn(() => answer.promise) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const result = session.edit();
    await vi.waitFor(() => expect(f.formula.editFormula).toHaveBeenCalled());
    vi.mocked(f.host.validateContext).mockResolvedValue({ status: 'conflict' });
    answer.resolve({ status: 'confirmed', latex: 'a + b' });
    expect(await result).toEqual({ status: 'conflict' });
    expect(f.formula.insertFormulaConditionally).not.toHaveBeenCalled();
  });
  it('links no stroke to symbols after a structural edit', async () => {
    const f = fixture({ formula: { editFormula: vi.fn(async () => ({ status: 'confirmed' as const, latex: 'a + b + c' })) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toMatchObject({ status: 'inserted', formula: { origin: 'edited', symbols: [] } });
  });
  it('accepts a host layout comparison', async () => {
    const f = fixture({ formula: { editFormula: vi.fn(async () => ({ status: 'confirmed' as const, latex: 'a+b' })), sameLayout: (a: string, b: string) => a.replaceAll(' ', '') === b.replaceAll(' ', '') } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toMatchObject({ status: 'inserted', formula: { origin: 'recognition', latex: 'a+b' } });
  });
  it('never retries an uncertain insertion', async () => {
    const f = fixture({ formula: { insertFormulaConditionally: vi.fn(async () => { throw new Error('response lost'); }) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toMatchObject({ status: 'unknown', operation: 'insert-formula', message: 'response lost', formula: { latex: 'a + b' } });
    expect(await session.edit()).toEqual({ status: 'stale', reason: 'cancelled' });
    expect(f.formula.insertFormulaConditionally).toHaveBeenCalledOnce();
  });
  it('reports an insertion the host refused as nothing inserted', async () => {
    const f = fixture({ formula: { insertFormulaConditionally: vi.fn(async () => ({ status: 'conflict' as const })) } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toEqual({ status: 'conflict' });
    expect(session.closed).toBe(true);
  });
  it('is unsupported without the host editor and insertion', async () => {
    const f = fixture({ formula: { editFormula: undefined } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(await session.edit()).toEqual({ status: 'unsupported' });
  });
});

describe('preview', () => {
  it('renders through the host renderer in the container document and highlights a symbol', async () => {
    const renderFormula = vi.fn(async (input: { latex: string; document: Document }) => {
      const element = input.document.createElement('span'); element.className = 'rendered'; element.textContent = input.latex; return { status: 'rendered' as const, element };
    });
    const f = fixture({ formula: { renderFormula } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const container = document.createElement('div'); document.body.append(container);
    const preview = session.mount(container);
    expect(await preview.ready).toEqual({ status: 'ready', rendered: 'host' });
    expect(renderFormula.mock.calls[0][0].document).toBe(container.ownerDocument);
    expect(container.querySelector('.rendered')?.textContent).toBe('a + b');
    expect(container.querySelectorAll('.inkcommons-formula-stroke')).toHaveLength(3);
    const b = [...container.querySelectorAll<HTMLButtonElement>('.inkcommons-formula-symbols button')].find(x => x.textContent === 'b')!;
    b.click();
    expect(container.querySelector('.inkcommons-formula-highlight')?.getAttribute('data-trace')).toBe('2');
    const six = [...container.querySelectorAll<HTMLButtonElement>('.inkcommons-formula-alternatives button')].find(x => x.textContent === '6')!;
    six.click();
    await vi.waitFor(() => expect(container.querySelector('.rendered')?.textContent).toBe('a + 6'));
    expect(container.querySelector('.inkcommons-formula-symbols .is-corrected')?.textContent).toBe('6');
    preview.dispose();
    expect(container.querySelector('.inkcommons-formula')).toBeNull();
  });
  it('shows readable LaTeX without a renderer or when rendering fails', async () => {
    const none = fixture();
    const container = document.createElement('div');
    const preview = (await open(none, 'occ', { strokes: [0, 1, 2] })).mount(container);
    expect(await preview.ready).toEqual({ status: 'ready', rendered: 'latex' });
    expect(container.querySelector('code.inkcommons-formula-latex')?.textContent).toBe('a + b');
    for (const renderFormula of [vi.fn(async () => ({ status: 'failed' as const })), vi.fn(async () => { throw new Error('renderer missing'); })]) {
      const f = fixture({ formula: { renderFormula } });
      const view = document.createElement('div');
      expect(await (await open(f, 'occ', { strokes: [0, 1, 2] })).mount(view).ready).toEqual({ status: 'ready', rendered: 'latex' });
      expect(view.querySelector('code')?.textContent).toBe('a + b');
    }
  });
  it('drops a late rendering of an older reading', async () => {
    const first = deferred<{ status: 'rendered'; element: Element }>();
    const renderFormula = vi.fn().mockReturnValueOnce(first.promise).mockImplementation(async (input: { latex: string; document: Document }) => {
      const element = input.document.createElement('span'); element.textContent = input.latex; return { status: 'rendered', element };
    });
    const f = fixture({ formula: { renderFormula } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const container = document.createElement('div');
    session.mount(container);
    session.correct(2, '6');
    await vi.waitFor(() => expect(container.querySelector('.inkcommons-formula-rendering span')?.textContent).toBe('a + 6'));
    const old = document.createElement('span'); old.textContent = 'a + b'; first.resolve({ status: 'rendered', element: old });
    await new Promise(r => setTimeout(r, 0));
    expect(container.querySelector('.inkcommons-formula-rendering span')?.textContent).toBe('a + 6');
  });
  it('offers the editor action and reports its outcome to the host', async () => {
    const f = fixture();
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    const container = document.createElement('div');
    await session.mount(container).ready;
    container.querySelector<HTMLButtonElement>('button[aria-label="Edit equation"]')!.click();
    await vi.waitFor(() => expect(f.formula.reportResult).toHaveBeenCalledWith(expect.objectContaining({ status: 'inserted' })));
  });
});

describe('privacy', () => {
  it('no ink leaves the device', async () => {
    const network = vi.fn(() => { throw new Error('network'); });
    vi.stubGlobal('fetch', network); vi.stubGlobal('XMLHttpRequest', network); vi.stubGlobal('WebSocket', network); vi.stubGlobal('EventSource', network);
    Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: network });
    const renderFormula = vi.fn(async (input: { latex: string; document: Document }) => ({ status: 'rendered' as const, element: input.document.createElement('span') }));
    const f = fixture({ formula: { renderFormula } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    session.correct(2, '6');
    await session.mount(document.createElement('div')).ready;
    expect((await session.edit()).status).toBe('inserted');
    expect(network).not.toHaveBeenCalled();
    // Ink reaches only the local reader; host formula calls get LaTeX, ordinals and digests.
    expect(leaks(f.recognize.mock.calls)).toBe(true);
    for (const method of ['readArtifact', 'renderFormula', 'editFormula', 'insertFormulaConditionally', 'reportResult'] as const) {
      const mock = f.formula[method] as unknown as { mock?: { calls: unknown[] } } | undefined;
      expect(leaks(mock?.mock?.calls ?? []), method).toBe(false);
    }
  });
});

describe('canonical LaTeX', () => {
  const rel = (list: [number, number, MathRelation['relation']][]) => list.map(([parent, child, relation]) => ({ parent, child, relation }));
  it('follows the recogniser writer for scripts, limits, roots and decorations', () => {
    expect(canonicalLatex(['x', '2', '+', '1'], rel([[0, 1, 'Sup'], [0, 2, 'Right'], [2, 3, 'Right']]))).toBe('x ^ { 2 } + 1');
    expect(canonicalLatex(['x', 'i', '2'], rel([[0, 1, 'Sub'], [0, 2, 'Sup']]))).toBe('x _ { i } ^ { 2 }');
    expect(canonicalLatex(['\\sum', 'i', 'n', 'i'], rel([[0, 1, 'Below'], [0, 2, 'Above'], [0, 3, 'Right']]))).toBe('\\sum _ { i } ^ { n } i');
    expect(canonicalLatex(['\\sum', 'i', 'n'], rel([[0, 1, 'Sub'], [0, 2, 'Sup']]))).toBe('\\sum _ { i } ^ { n }');
    expect(canonicalLatex(['\\int', '0', '1'], rel([[0, 1, 'Below'], [0, 2, 'Above']]))).toBe('\\int _ { 0 } ^ { 1 }');
    expect(canonicalLatex(['\\sqrt', '3', 'x'], rel([[0, 1, 'Above'], [0, 2, 'Inside']]))).toBe('\\sqrt [ 3 ] { x }');
    expect(canonicalLatex(['\\sqrt', ']', 'x'], rel([[0, 1, 'Above'], [0, 2, 'Inside']]))).toBe('\\sqrt [ { ] } ] { x }');
    expect(canonicalLatex(['\\overrightarrow', 'u'], rel([[0, 1, 'Below']]))).toBe('\\vec { u }');
    expect(canonicalLatex(['\\overrightarrow', 'A', 'B'], rel([[0, 1, 'Below'], [1, 2, 'Right']]))).toBe('\\overrightarrow { A B }');
    expect(canonicalLatex(['-', 'a', 'b'], rel([[0, 1, 'Above'], [0, 2, 'Below']]))).toBe('\\frac { a } { b }');
    expect(canonicalLatex(['-', 'a'], rel([[0, 1, 'Right']]))).toBe('- a');
  });
  it('refuses graphs that are not a layout', () => {
    expect(canonicalLatex([], [])).toBeNull();
    expect(canonicalLatex(['-', 'a'], rel([[0, 1, 'Above']]))).toBeNull();
    expect(canonicalLatex(['x', 'a'], rel([[0, 1, 'Above']]))).toBeNull();
    expect(canonicalLatex(['x', 'a'], rel([[0, 1, 'Inside']]))).toBeNull();
    expect(canonicalLatex(['\\sqrt', 'a'], rel([[0, 1, 'Right']]))).toBeNull();
    expect(canonicalLatex(['a', 'b'], [])).toBeNull();
    expect(canonicalLatex(['\\sum', 'i', 'j'], rel([[0, 1, 'Sub'], [0, 2, 'Below']]))).toBeNull();
  });
});

describe('canonical MathML', () => {
  const rel = (list: [number, number, MathRelation['relation']][]) => list.map(([parent, child, relation]) => ({ parent, child, relation }));
  it('writes the specification example', () => {
    expect(canonicalMathml(['x', '2', '+', '1'], rel([[0, 1, 'Sup'], [0, 2, 'Right'], [2, 3, 'Right']])))
      .toBe(M('<msup><mi data-symbol="0">x</mi><mn data-symbol="1">2</mn></msup><mo data-symbol="2">+</mo><mn data-symbol="3">1</mn>'));
  });
  it('follows the recogniser writer for tokens, structures and decorations', () => {
    const one = (label: string) => canonicalMathml([label], []);
    expect(one('7')).toBe(M('<mn data-symbol="0">7</mn>'));
    expect(one('\\alpha')).toBe(M('<mi data-symbol="0">α</mi>'));
    expect(one('\\sin')).toBe(M('<mi data-symbol="0">sin</mi>'));
    expect(one('\\lim')).toBe(M('<mi data-symbol="0">lim</mi>'));
    expect(one('\\infty')).toBe(M('<mi data-symbol="0">∞</mi>'));
    expect(one('-')).toBe(M('<mo data-symbol="0">−</mo>'));
    expect(one('\\int')).toBe(M('<mo data-symbol="0">∫</mo>'));
    expect(one('\\{')).toBe(M('<mo data-symbol="0">{</mo>'));
    expect(one('<')).toBe(M('<mo data-symbol="0">&lt;</mo>'));
    expect(one('\\partial')).toBe(M('<mi data-symbol="0">∂</mi>'));
    expect(one('\\mathbb{R}')).toBe(M('<mi data-symbol="0">ℝ</mi>'));
    expect(one('\\forall')).toBe(M('<mo data-symbol="0">∀</mo>'));
    // Index before radicand in reading order, after it in MathML.
    expect(canonicalMathml(['\\sqrt', '3', 'x'], rel([[0, 1, 'Above'], [0, 2, 'Inside']]))).toBe(M('<mroot data-symbol="0"><mi data-symbol="2">x</mi><mn data-symbol="1">3</mn></mroot>'));
    expect(canonicalMathml(['\\sqrt', 'x', '2'], rel([[0, 1, 'Inside'], [0, 2, 'Sup']]))).toBe(M('<msup><msqrt data-symbol="0"><mi data-symbol="1">x</mi></msqrt><mn data-symbol="2">2</mn></msup>'));
    expect(canonicalMathml(['\\int', '0', '1'], rel([[0, 1, 'Below'], [0, 2, 'Above']]))).toBe(M('<msubsup><mo data-symbol="0">∫</mo><mn data-symbol="1">0</mn><mn data-symbol="2">1</mn></msubsup>'));
    expect(canonicalMathml(['\\prod', 'n'], rel([[0, 1, 'Above']]))).toBe(M('<mover><mo data-symbol="0">∏</mo><mi data-symbol="1">n</mi></mover>'));
    expect(canonicalMathml(['\\overrightarrow', 'u'], rel([[0, 1, 'Below']]))).toBe(M('<mover accent="true"><mi data-symbol="1">u</mi><mo data-symbol="0">→</mo></mover>'));
    expect(canonicalMathml(['\\underline', 'x'], rel([[0, 1, 'Above']]))).toBe(M('<munder accentunder="true"><mi data-symbol="1">x</mi><mo data-symbol="0">_</mo></munder>'));
  });
  it('matches the recogniser on its reference layouts', () => {
    // A selection of eval/fixtures/math-layouts.json of InkCommons Recognition (1b17835), written by
    // LabelGraph::canonical_latex and LabelGraph::mathml.
    const layouts: { symbols: string[]; relations: MathRelation[]; latex: string; mathml: string }[] = JSON.parse(readFileSync('tests/fixtures/math-layouts.json', 'utf8'));
    expect(layouts).toHaveLength(10);
    for (const layout of layouts) {
      expect(canonicalLatex(layout.symbols, layout.relations), layout.latex).toBe(layout.latex);
      expect(canonicalMathml(layout.symbols, layout.relations), layout.latex).toBe(layout.mathml);
    }
  });
  it('refuses graphs that are not a layout, out of reading order or with unknown labels', () => {
    expect(canonicalMathml([], [])).toBeNull();
    expect(canonicalMathml(['-', 'a'], rel([[0, 1, 'Above']]))).toBeNull();
    expect(canonicalMathml(['\\later'], [])).toBeNull();
    // The recogniser numbers symbols in reading order; these symbols are not in that order.
    expect(canonicalMathml(['b', '+', 'a'], rel([[2, 1, 'Right'], [1, 0, 'Right']]))).toBeNull();
    expect(canonicalLatex(['b', '+', 'a'], rel([[2, 1, 'Right'], [1, 0, 'Right']]))).toBe('a + b');
  });
});

describe('MathML of corrected readings', () => {
  it('rebuilds the MathML as the recogniser writes it, and the host renders it', async () => {
    const renderFormula = mathmlRenderer();
    const f = fixture({ recognize: () => reading([written(aPlusB())]), formula: { renderFormula } });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.reading().mathml).toBe(M('<mi data-symbol="0">a</mi><mo data-symbol="1">+</mo><mi data-symbol="2">b</mi>'));
    const change = session.correct(2, '6');
    expect(change.status === 'changed' && change.reading.mathml).toBe(M('<mi data-symbol="0">a</mi><mo data-symbol="1">+</mo><mn data-symbol="2">6</mn>'));
    const container = document.createElement('div'); document.body.append(container);
    await session.mount(container).ready;
    expect(renderFormula.mock.calls.at(-1)![0]).toMatchObject({ latex: 'a + 6', mathml: M('<mi data-symbol="0">a</mi><mo data-symbol="1">+</mo><mn data-symbol="2">6</mn>') });
    expect(container.querySelector('.inkcommons-formula-rendering mn')?.textContent).toBe('6');
    session.undo();
    expect(session.reading().mathml).toBe(M('<mi data-symbol="0">a</mi><mo data-symbol="1">+</mo><mi data-symbol="2">b</mi>'));
  });
  it('rebuilds fractions and roots', async () => {
    const f = fixture({ recognize: () => reading([written(fraction())]) });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.correct(2, '\\pi')).toMatchObject({ reading: { latex: '\\frac { 1 } { \\pi }', mathml: M('<mfrac data-symbol="0"><mn data-symbol="1">1</mn><mi data-symbol="2">π</mi></mfrac>') } });
  });
  it('leaves MathML out when the candidate does not rebuild to its own MathML', async () => {
    const f = fixture({ recognize: () => reading([aPlusB()]) });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    expect(session.reading().mathml).toBe(MATHML);
    expect(session.correct(2, '6')).toMatchObject({ status: 'changed', reading: { latex: 'a + 6', corrected: true } });
    expect(session.reading()).not.toHaveProperty('mathml');
  });
  it('leaves MathML out when a correction would number symbols out of reading order', async () => {
    const f = fixture({ recognize: () => reading([written(fraction())]) });
    const session = await open(f, 'occ', { strokes: [0, 1, 2] });
    // A sum reads its lower limit first: data-symbol 1 would name the denominator.
    expect(session.correct(0, '\\sum')).toMatchObject({ status: 'changed', reading: { latex: '\\sum _ { 2 } ^ { 1 }' } });
    expect(session.reading()).not.toHaveProperty('mathml');
  });
});

describe('ink and symbols in the preview', () => {
  // `sin` written with one stroke for `s` and `i`, then `n`; the last stroke is a stray mark.
  const split = (): MathResult => ({
    kind: 'math', version: 1, vocabulary: 'inkcommons-math/1', partial: false, model: { ...MATH_PREVIEW_M8_17B.model },
    candidates: [{
      score: 0.8,
      symbols: [
        { label: 's', score: 0.8, ink: [{ stroke: 0, start: 0, end: 2 }], alternatives: [{ label: '5', score: 0.1 }] },
        { label: 'i', score: 0.8, ink: [{ stroke: 0, start: 2, end: 3 }], alternatives: [] },
        { label: 'n', score: 0.8, ink: [{ stroke: 1, start: 0, end: 3 }], alternatives: [{ label: 'h', score: 0.1 }] },
      ],
      relations: [{ parent: 0, child: 1, relation: 'Right' }, { parent: 1, child: 2, relation: 'Right' }],
      latex: 's i n', mathml: canonicalMathml(['s', 'i', 'n'], [{ parent: 0, child: 1, relation: 'Right' }, { parent: 1, child: 2, relation: 'Right' }])!,
      unassigned: [{ stroke: 2, start: 0, end: 3 }],
    }],
  });
  async function mounted(renderFormula = mathmlRenderer()) {
    const f = fixture({ recognize: () => split(), formula: { renderFormula } });
    const session = await open(f, 'occ', { strokes: [4, 5, 6] });
    const container = document.createElement('div'); document.body.append(container);
    expect(await session.mount(container).ready).toMatchObject({ rendered: 'host' });
    const q = (selector: string) => container.querySelector(selector);
    const all = (selector: string) => [...container.querySelectorAll(selector)];
    const linked = () => all('.inkcommons-formula-symbols button.is-linked').map(b => b.textContent);
    const hovered = () => all('.inkcommons-formula-hover').map(p => p.getAttribute('data-trace') + ':' + p.getAttribute('points')!.split(' ').length);
    return { f, session, container, q, all, linked, hovered };
  }
  it('hovering a stroke marks the symbol that owns those points', async () => {
    const { q, all, linked, hovered } = await mounted();
    // One target per symbol range: the shared stroke has two.
    expect(all('.inkcommons-formula-target').map(t => `${t.getAttribute('data-trace')}/${t.getAttribute('data-symbol')}`)).toEqual(['4/0', '4/1', '5/2']);
    pointer(q('.inkcommons-formula-target[data-symbol="1"]')!, 'pointerover');
    expect(linked()).toEqual(['i']);
    // A one-point range is drawn as a dot.
    expect(hovered()).toEqual(['4:2']);
    expect(all('.inkcommons-formula-rendering .inkcommons-formula-linked').map(e => e.textContent)).toEqual(['i']);
    pointer(q('.inkcommons-formula-target[data-symbol="2"]')!, 'pointerover');
    expect(linked()).toEqual(['n']);
    pointer(q('svg.inkcommons-formula-ink')!, 'pointerleave');
    expect(linked()).toEqual([]);
    expect(hovered()).toEqual([]);
    expect(all('.inkcommons-formula-linked')).toHaveLength(0);
  });
  it('clicking a stroke selects its symbol and offers its alternatives', async () => {
    const { q, all } = await mounted();
    q('.inkcommons-formula-target[data-symbol="0"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(q('button[aria-label="Symbol 1: s"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(all('.inkcommons-formula-highlight').map(p => p.getAttribute('data-trace'))).toEqual(['4']);
    expect(all('.inkcommons-formula-alternatives button').map(b => b.textContent)).toEqual(['5']);
    expect(all('.inkcommons-formula-rendering .inkcommons-formula-linked').map(e => e.textContent)).toEqual(['s']);
  });
  it('moves between strokes with the keyboard', async () => {
    const { q, linked } = await mounted();
    const ink = q('svg.inkcommons-formula-ink')!;
    expect(ink.getAttribute('tabindex')).toBe('0');
    key(ink, 'ArrowRight');
    expect(q('.inkcommons-formula-hint')?.textContent).toBe('Stroke 1 of 3: s, i');
    expect(linked()).toEqual(['s', 'i']);
    expect(q('.inkcommons-formula-cursor')?.getAttribute('data-trace')).toBe('4');
    key(ink, 'End');
    expect(q('.inkcommons-formula-hint')?.textContent).toBe('Stroke 3 of 3: not part of a symbol');
    expect(linked()).toEqual([]);
    key(ink, 'ArrowLeft');
    expect(linked()).toEqual(['n']);
    key(ink, 'Enter');
    expect(q('button[aria-label="Symbol 3: n"]')?.getAttribute('aria-pressed')).toBe('true');
    key(ink, 'Escape');
    expect(q('.inkcommons-formula-cursor')).toBeNull();
    expect(q('.inkcommons-formula-hint')?.textContent).toBe('');
  });
  it('hovering a rendered symbol highlights its ink, also after a correction', async () => {
    const { session, q, all, linked, hovered } = await mounted();
    pointer(q('.inkcommons-formula-rendering [data-symbol="0"]')!, 'pointerover');
    expect(hovered()).toEqual(['4:2']);
    expect(linked()).toEqual(['s']);
    pointer(q('.inkcommons-formula-rendering')!, 'pointerleave');
    expect(hovered()).toEqual([]);
    session.correct(2, 'h');
    await vi.waitFor(() => expect(q('.inkcommons-formula-rendering [data-symbol="2"]')?.textContent).toBe('h'));
    pointer(q('.inkcommons-formula-rendering [data-symbol="2"]')!, 'pointerover');
    expect(hovered()).toEqual(['5:3']);
    q('.inkcommons-formula-rendering [data-symbol="2"]')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(q('button[aria-label="Symbol 3: h (read as n)"]')?.getAttribute('aria-pressed')).toBe('true');
    expect(all('.inkcommons-formula-highlight').map(p => p.getAttribute('data-trace'))).toEqual(['5']);
  });
  it('ignores renderings without symbol indices and indices outside the reading', async () => {
    const renderFormula = vi.fn(async (input: { document: Document }) => {
      const span = input.document.createElement('span');
      span.innerHTML = '<b>plain</b><i data-symbol="7">out</i><i data-symbol="x">bad</i>';
      return { status: 'rendered' as const, element: span };
    });
    const { q, linked, hovered } = await mounted(renderFormula);
    for (const target of ['b', 'i[data-symbol="7"]', 'i[data-symbol="x"]']) {
      pointer(q(`.inkcommons-formula-rendering ${target}`)!, 'pointerover');
      expect(linked()).toEqual([]); expect(hovered()).toEqual([]);
    }
  });
});

describe('region selection', () => {
  const view = async (f: ReturnType<typeof fixture>, options: Parameters<typeof f.plugin.selectFormulaStrokes>[3] = {}, occurrence: unknown = 'occ') => {
    const container = document.createElement('div'); document.body.append(container);
    const result = f.plugin.selectFormulaStrokes(container, ctx, occurrence, options);
    await vi.waitFor(() => expect(container.querySelector('.inkcommons-formula-select')).not.toBeNull());
    const q = (selector: string) => container.querySelector(selector);
    const ink = q('svg.inkcommons-formula-ink')!;
    const button = (name: string) => [...container.querySelectorAll('button')].find(b => b.textContent === name)!;
    const selected = () => [...container.querySelectorAll('.inkcommons-formula-stroke.is-selected')].map(p => Number(p.getAttribute('data-trace')));
    return { container, result, q, ink, button, selected, status: () => q('.inkcommons-formula-status')?.textContent };
  };
  it('picks the strokes a loop surrounds, as the shared editor lasso does', () => {
    const ink = [[{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 8, y: 0 }], [{ x: 20, y: 0 }, { x: 24, y: 0 }], [], [{ x: 2, y: 30 }]];
    const box = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
    expect(strokesInLoop(ink, box(-1, -1, 30, 5))).toEqual([0, 1]);
    // Two of three points inside is enough, one of three is not.
    expect(strokesInLoop(ink, box(-1, -1, 5, 5))).toEqual([0]);
    expect(strokesInLoop(ink, box(-1, -1, 2, 5))).toEqual([]);
    expect(strokesInLoop(ink, box(-1, -1, 30, 40), [3, 0, 2])).toEqual([0, 3]);
    expect(strokesInLoop(ink, [{ x: 0, y: 0 }, { x: 9, y: 9 }])).toEqual([]);
  });
  it('lets the writer choose strokes with the keyboard and reads only those', async () => {
    const f = fixture();
    const v = await view(f);
    expect(v.status()).toBe('No stroke selected.');
    expect(v.button('Read formula').disabled).toBe(true);
    expect(v.ink.getAttribute('tabindex')).toBe('0');
    key(v.ink, 'ArrowRight'); key(v.ink, 'ArrowRight'); key(v.ink, ' ');
    expect(v.q('.inkcommons-formula-hint')?.textContent).toBe('Stroke 2 of 10, selected');
    key(v.ink, 'ArrowRight'); key(v.ink, ' '); key(v.ink, 'ArrowRight'); key(v.ink, ' ');
    expect(v.selected()).toEqual([1, 2, 3]);
    expect(v.status()).toBe('3 strokes selected.');
    key(v.ink, 'Enter');
    expect(await v.result).toEqual({ status: 'selected', strokes: [1, 2, 3], revision: expect.any(String) });
    expect(v.container.querySelector('.inkcommons-formula-select')).toBeNull();
    const session = await open(f, 'occ', { strokes: [1, 2, 3] });
    expect(session.strokes).toEqual([1, 2, 3]);
    expect(f.recognize.mock.calls[0][0]).toHaveLength(3);
  });
  it('toggles a stroke on a tap and selects all or none', async () => {
    const f = fixture();
    const v = await view(f, { strokes: [7] });
    expect(v.selected()).toEqual([7]);
    const hit = v.q('.inkcommons-formula-target[data-trace="4"]')!;
    pointer(hit, 'pointerdown', { clientX: 10, clientY: 10 }); pointer(hit, 'pointerup', { clientX: 11, clientY: 10 });
    expect(v.selected()).toEqual([4, 7]);
    pointer(hit, 'pointerdown', { clientX: 10, clientY: 10 }); pointer(hit, 'pointerup', { clientX: 10, clientY: 10 });
    expect(v.selected()).toEqual([7]);
    v.button('Select all').click();
    expect(v.selected()).toHaveLength(10);
    key(v.ink, 'a', { ctrlKey: true });
    v.button('Clear').click();
    expect(v.selected()).toEqual([]);
    key(v.ink, 'a', { ctrlKey: true });
    expect(v.selected()).toHaveLength(10);
    v.button('Read formula').click();
    expect(await v.result).toEqual({ status: 'selected', strokes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], revision: expect.any(String) });
  });
  it('reopens a stored region in its own order and refuses a selection that cuts it', async () => {
    const source = updateMathRegions(plain, [{ strokes: [2, 0, 1], result: reading([aPlusB()]) }]);
    const f = fixture({ source });
    const v = await view(f);
    expect(v.container.querySelectorAll('.inkcommons-formula-stroke.is-region')).toHaveLength(3);
    v.button('Stored formula 1').click();
    expect(v.status()).toBe('3 strokes selected.');
    key(v.ink, 'End'); key(v.ink, ' ');
    expect(v.button('Read formula').disabled).toBe(true);
    expect(v.status()).toMatch(/cuts a stored formula/);
    key(v.ink, ' '); key(v.ink, 'Home'); key(v.ink, ' ');
    expect(v.button('Read formula').disabled).toBe(true);
    key(v.ink, ' ');
    key(v.ink, 'Enter');
    const chosen = await v.result;
    expect(chosen).toEqual({ status: 'selected', strokes: [2, 0, 1], revision: expect.any(String) });
    const session = await open(f, 'occ', { strokes: [2, 0, 1], revision: chosen.status === 'selected' ? chosen.revision : '' });
    expect(session.origin).toBe('stored');
  });
  it('cancels with Escape, the cancel button, the signal or disposal, and removes the view', async () => {
    const f = fixture();
    const one = await view(f);
    key(one.ink, 'Escape');
    expect(await one.result).toEqual({ status: 'cancelled' });
    const two = await view(f, { strokes: [1] });
    two.button('Cancel').click();
    expect(await two.result).toEqual({ status: 'cancelled' });
    const controller = new AbortController();
    const three = await view(f, { signal: controller.signal });
    controller.abort();
    expect(await three.result).toEqual({ status: 'cancelled' });
    const four = await view(f);
    f.plugin.dispose();
    expect(await four.result).toEqual({ status: 'cancelled' });
    expect(document.querySelector('.inkcommons-formula-select')).toBeNull();
    expect(f.recognize).not.toHaveBeenCalled();
  });
  it('is unsupported without the formula capability, for SVG, a drawing without strokes and a later annotation', async () => {
    const container = document.createElement('div');
    expect(await fixture({ formula: false }).plugin.selectFormulaStrokes(container, ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'capability' });
    expect(await fixture({ source: '<svg xmlns="http://www.w3.org/2000/svg"></svg>' }).plugin.selectFormulaStrokes(container, ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'format' });
    expect(await fixture({ source: plain.replace(/<trace>.*<\/trace>/, '') }).plugin.selectFormulaStrokes(container, ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'format' });
    const later = plain.replace('<traceFormat>', '<annotation type="inkcommons-math" encoding="application/json">{"version":2,"regions":[]}</annotation><traceFormat>');
    expect(await fixture({ source: later }).plugin.selectFormulaStrokes(container, ctx, 'occ')).toEqual({ status: 'unsupported', reason: 'annotation' });
    expect(container.childElementCount).toBe(0);
  });
  const choose = async (f: ReturnType<typeof fixture>, strokes: number[]) => {
    const v = await view(f, { strokes });
    key(v.ink, 'Enter');
    const chosen = await v.result;
    if (chosen.status !== 'selected') throw new Error(JSON.stringify(chosen));
    return chosen;
  };
  it('reads a selection of the drawing it was made on', async () => {
    const f = fixture();
    const chosen = await choose(f, [1, 2, 3]);
    const session = await open(f, 'occ', { strokes: chosen.strokes, revision: chosen.revision });
    expect(session.strokes).toEqual([1, 2, 3]);
    // Edits elsewhere, and new strokes after them, leave the selected traces as they were.
    f.setContent(plain.replace('101.125', '101.5').replace('</ink>', `<trace>${segment(300, 300, 5, 5, 5000)}</trace></ink>`));
    expect((await f.plugin.readFormula(ctx, 'occ', { strokes: chosen.strokes, revision: chosen.revision })).status).toBe('ready');
  });
  it('refuses a selection whose traces changed since', async () => {
    const f = fixture();
    const chosen = await choose(f, [1, 2, 3]);
    const stale = { status: 'stale', reason: 'selection' };
    // A selected stroke moved.
    f.setContent(plain.replace('121.125', '121.5'));
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: chosen.strokes, revision: chosen.revision })).toEqual(stale);
    // An earlier stroke was erased: the ordinals now name other traces.
    f.setContent(plain.replace(`<trace>${traces[0]}</trace>`, ''));
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: chosen.strokes, revision: chosen.revision })).toEqual(stale);
    // Same samples, other channels.
    f.setContent(plain.replace('<channel name="F" type="decimal"/>', '<channel name="P" type="decimal"/>'));
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: chosen.strokes, revision: chosen.revision })).toEqual(stale);
    // The revision belongs to its strokes.
    f.setContent(plain);
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: [1, 2], revision: chosen.revision })).toEqual(stale);
    expect(await f.plugin.readFormula(ctx, 'occ', { strokes: [1, 2, 3], revision: 'other' })).toEqual(stale);
    expect(f.recognize).not.toHaveBeenCalled();
    expect((await f.plugin.readFormula(ctx, 'occ', { strokes: chosen.strokes, revision: chosen.revision })).status).toBe('ready');
  });
  it('reads the strokes as they are now without a revision', async () => {
    const f = fixture();
    const chosen = await choose(f, [1, 2, 3]);
    f.setContent(plain.replace('121.125', '121.5'));
    const session = await open(f, 'occ', { strokes: chosen.strokes });
    expect(session.strokes).toEqual([1, 2, 3]);
  });
  it('reports a stale context without showing the drawing', async () => {
    const f = fixture();
    vi.mocked(f.host.validateContext).mockResolvedValueOnce({ status: 'conflict' });
    const container = document.createElement('div');
    expect(await f.plugin.selectFormulaStrokes(container, ctx, 'occ')).toEqual({ status: 'conflict' });
    expect(container.childElementCount).toBe(0);
  });
});
