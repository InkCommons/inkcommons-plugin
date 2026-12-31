import { createInkCommonsPlugin } from '../src/index';
const token = { opaque: 'selection' };
const context = { vaultId: 'v', epoch: { n: 1 }, noteId: 'n', noteRevision: { v: 1 }, selectionToken: token };
let content = '';
const preferences = new Map<string, string>([['pwo.draw.pressure', '0']]);
let attachment: { id: string; path: string; revision: string; format: 'inkml' | 'svg' } = { id: 'a', path: 'notes/ink.inkml', revision: 'r1', format: 'inkml' };
const host: any = {
  editorContainer: () => document.getElementById('editor')!, reportResult: () => {},
  editorStorage: { getItem: (key: string) => preferences.get(key) ?? null, setItem: (key: string, value: string) => preferences.set(key, value), removeItem: (key: string) => preferences.delete(key) },
  renderMermaid: async () => ({ status: 'rendered', svg: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 50"><rect x="0" y="0" width="100" height="50"/></svg>', width: 100, height: 50 }),
  validateContext: async () => ({ status: 'valid' }),
  createAttachmentConditionally: async (_context: unknown, input: { content: string; format: 'inkml' | 'svg' }) => { content = input.content; attachment = { ...attachment, path: `notes/ink.${input.format}`, format: input.format }; return { status: 'created', attachment }; },
  insertReferenceConditionally: async (_context: unknown, input: { selectionToken: unknown }) => { if (input.selectionToken !== token) throw new Error('Opaque token changed'); return { status: 'inserted', occurrenceToken: 'occ' }; },
  readAttachment: async () => ({ status: 'read', attachment, content }),
  replaceAttachmentConditionally: async () => ({ status: 'saved', attachment }),
  removeReferenceConditionally: async () => ({ status: 'removed' }),
};
(window as any).inkTest = { plugin: createInkCommonsPlugin(host), context, preferences, getContent: () => content };

// Formula preview with a local reader double and synthetic straight segments.
const formulaSource = '<ink xmlns="http://www.w3.org/2003/InkML">' + [[10, 10, 10, 50], [30, 30, 60, 30], [45, 15, 45, 45], [80, 10, 80, 50]]
  .map(([x0, y0, x1, y1]) => `<trace>${x0} ${y0}, ${(x0 + x1) / 2} ${(y0 + y1) / 2}, ${x1} ${y1}</trace>`).join('') + '</ink>';
const symbol = (label: string, strokes: number[], alternatives: string[] = []) => ({ label, score: 0.9, ink: strokes.map(stroke => ({ stroke, start: 0, end: 3 })), alternatives: alternatives.map((l, i) => ({ label: l, score: 0.05 - i * 0.01 })) });
const formulaHost: any = {
  ...host, readAttachment: async () => ({ status: 'read', attachment: { ...attachment, format: 'inkml' }, content: formulaSource }),
  formula: {
    model: { id: 'test', experimental: true, model: { id: 'test-model', version: '1' }, vocabulary: 'inkcommons-math/1', card: '', module: { name: 'module', path: 'm', url: '', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 0 },
      pairs: { name: 'pairs', path: 'p', url: '', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 0 }, pairsAlphabet: { name: 'pairsAlphabet', path: 'pa', url: '', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 0 },
      context: { name: 'context', path: 'c', url: '', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 0 }, contextAlphabet: { name: 'contextAlphabet', path: 'ca', url: '', sha256: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855', bytes: 0 } },
    readArtifact: async () => new Uint8Array(0),
  },
};
const formulaRuntime = async () => ({ recognize: async () => ({
  kind: 'math', version: 1, vocabulary: 'inkcommons-math/1', partial: false, model: { id: 'test-model', version: '1' },
  candidates: [{ score: 0.9, symbols: [symbol('1', [0], ['l']), symbol('+', [1, 2]), symbol('1', [3], ['7'])], relations: [{ parent: 0, child: 1, relation: 'Right' }, { parent: 1, child: 2, relation: 'Right' }], latex: '1 + 1', mathml: '<math xmlns="http://www.w3.org/1998/Math/MathML"><mn data-symbol="0">1</mn><mo data-symbol="1">+</mo><mn data-symbol="2">1</mn></math>', unassigned: [] }],
}) });
// The browser renders the MathML natively, keeping its data-symbol attributes.
const renderFormula = async (input: { latex: string; mathml?: string; document: Document }) => {
  if (!input.mathml) return { status: 'failed' };
  const parsed = new DOMParser().parseFromString(input.mathml, 'application/xml').documentElement;
  return { status: 'rendered', element: input.document.importNode(parsed, true) };
};
(window as any).inkTest.formula = {
  plugin: createInkCommonsPlugin(formulaHost, { formulaRuntime }), context,
  rendered: createInkCommonsPlugin({ ...formulaHost, formula: { ...formulaHost.formula, renderFormula } }, { formulaRuntime }),
};
