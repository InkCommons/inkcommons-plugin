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
