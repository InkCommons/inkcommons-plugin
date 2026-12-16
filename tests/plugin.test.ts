// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { emptyDrawing, toInkml } from '@inkcommons/core/editor';
import { createInkCommonsPlugin } from '../src/plugin';
import type { Attachment, InkContext, InkHost } from '../src/host';

const ctx: InkContext = { vaultId: 'v', epoch: { generation: 1 }, noteId: 'n', noteRevision: { version: 3 }, selectionToken: { opaque: true } };
const attachment: Attachment = { id: 'a', path: '🕵️ private/drawing.inkml', revision: { etag: 'r' }, format: 'inkml' };
const source = toInkml(emptyDrawing(1200, 800));
function fixture() {
  const host: InkHost = {
    reportResult: vi.fn(),
    editorContainer: () => document.createElement('div'),
    validateContext: vi.fn(async () => ({ status: 'valid' })),
    createAttachmentConditionally: vi.fn(async () => ({ status: 'created', attachment })),
    insertReferenceConditionally: vi.fn(async () => ({ status: 'inserted', occurrenceToken: 'occ' })),
    readAttachment: vi.fn(async () => ({ status: 'read', attachment, content: source })),
    replaceAttachmentConditionally: vi.fn(async () => ({ status: 'saved', attachment })),
    removeReferenceConditionally: vi.fn(async () => ({ status: 'removed' })),
    trashAttachmentConditionally: vi.fn(async () => ({ status: 'trashed' })),
    insertCopyReferenceConditionally: vi.fn(async () => ({ status: 'inserted', occurrenceToken: 'copy' })),
    confirm: vi.fn(async () => true),
  };
  const editor = { edit: vi.fn(async () => ({ status: 'unchanged' } as const)) };
  return { host, editor, plugin: createInkCommonsPlugin(host, { editor }) };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(r => { resolve = r; }); return { promise, resolve }; }

describe('host transaction contract', () => {
  it('creates an inline InkML block only through the explicitly requested host capability', async () => {
    const { host, plugin } = fixture();
    host.insertInlineInkConditionally = vi.fn(async () => ({ status: 'inserted', occurrenceToken: 'inline-occ' }));
    expect(await plugin.create(ctx, { storage: 'inline' })).toEqual({ status: 'created-inline', occurrenceToken: 'inline-occ' });
    const call = vi.mocked(host.insertInlineInkConditionally).mock.calls[0];
    expect(call[0]).toBe(ctx); expect(call[1].selectionToken).toBe(ctx.selectionToken);
    expect(call[1].content).toContain('<ink');
    expect(host.createAttachmentConditionally).not.toHaveBeenCalled(); expect(host.insertReferenceConditionally).not.toHaveBeenCalled();
  });
  it('refuses missing inline capability before opening the editor', async () => {
    const { editor, plugin } = fixture();
    expect(await plugin.create(ctx, { storage: 'inline' })).toEqual({ status: 'unsupported' });
    expect(editor.edit).not.toHaveBeenCalled();
  });
  it('reports an uncertain inline dispatch without retrying', async () => {
    const { host, plugin } = fixture();
    host.insertInlineInkConditionally = vi.fn(async () => { throw new Error('response lost'); });
    expect(await plugin.create(ctx, { storage: 'inline' })).toMatchObject({ status: 'unknown', operation: 'insert-inline' });
    expect(host.insertInlineInkConditionally).toHaveBeenCalledTimes(1); expect(host.createAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('respects an inline commit acknowledged after cancellation', async () => {
    const { host, plugin } = fixture(); const pending = deferred<{ status: 'inserted'; occurrenceToken: unknown }>();
    host.insertInlineInkConditionally = vi.fn(() => pending.promise);
    const controller = new AbortController(); const result = plugin.create(ctx, { storage: 'inline', signal: controller.signal });
    await vi.waitFor(() => expect(host.insertInlineInkConditionally).toHaveBeenCalled());
    controller.abort(); pending.resolve({ status: 'inserted', occurrenceToken: 'committed-inline' });
    expect(await result).toEqual({ status: 'created-inline', occurrenceToken: 'committed-inline' });
  });
  it('returns an SVG draft instead of silently flattening it into inline InkML', async () => {
    const { toSvg } = await import('@inkcommons/core/editor');
    const { host, editor, plugin } = fixture();
    host.insertInlineInkConditionally = vi.fn(async () => ({ status: 'inserted', occurrenceToken: 'inline-occ' }));
    const drawing = emptyDrawing(); drawing.shapes.push({ id: 'rect', kind: 'rect', x: 0, y: 0, w: 40, h: 40 });
    const svg = toSvg(drawing); vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'saved', text: svg } as never);
    expect(await plugin.create(ctx, { storage: 'inline' })).toEqual({ status: 'unsupported', format: 'svg', draft: svg });
    expect(host.insertInlineInkConditionally).not.toHaveBeenCalled(); expect(host.createAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('creates blank ink and passes the exact opaque context and selection token to the host', async () => {
    const { host, editor, plugin } = fixture();
    const result = await plugin.create(ctx);
    expect(result).toEqual({ status: 'created', attachment, occurrenceToken: 'occ' });
    expect(editor.edit).toHaveBeenCalledOnce();
    expect(vi.mocked(host.createAttachmentConditionally).mock.calls[0][0]).toBe(ctx);
    expect(vi.mocked(host.insertReferenceConditionally).mock.calls[0][1].selectionToken).toBe(ctx.selectionToken);
    expect(vi.mocked(host.insertReferenceConditionally).mock.calls[0][1].attachment.path).toBe(attachment.path);
  });
  it('does not write when editing is cancelled or the context becomes stale', async () => {
    const { host, editor, plugin } = fixture();
    vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'cancelled' } as never);
    expect(await plugin.create(ctx)).toEqual({ status: 'cancelled' });
    expect(host.createAttachmentConditionally).not.toHaveBeenCalled();
    vi.mocked(host.validateContext).mockResolvedValueOnce({ status: 'valid' }).mockResolvedValueOnce({ status: 'conflict' });
    expect(await plugin.create(ctx)).toEqual({ status: 'conflict' });
    expect(host.createAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('keeps an acknowledged file unlinked when insertion is definitely refused', async () => {
    const { host, plugin } = fixture();
    vi.mocked(host.insertReferenceConditionally).mockResolvedValueOnce({ status: 'conflict' });
    expect(await plugin.create(ctx)).toEqual({ status: 'unlinked', attachment, reason: 'conflict' });
    expect(host.trashAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('reports indeterminate create or insert outcomes without retry or silent deletion', async () => {
    const { host, plugin } = fixture();
    vi.mocked(host.createAttachmentConditionally).mockRejectedValueOnce(new Error('response lost'));
    expect(await plugin.create(ctx)).toMatchObject({ status: 'unknown', operation: 'create' });
    expect(host.createAttachmentConditionally).toHaveBeenCalledTimes(1); expect(host.insertReferenceConditionally).not.toHaveBeenCalled();
    vi.mocked(host.insertReferenceConditionally).mockRejectedValueOnce(new Error('dispatch outcome unknown'));
    expect(await plugin.create(ctx)).toMatchObject({ status: 'unknown', operation: 'insert', attachment });
    expect(host.trashAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('passes through a possible path from an indeterminate file write', async () => {
    const { host, plugin } = fixture();
    vi.mocked(host.createAttachmentConditionally!).mockResolvedValueOnce({ status: 'unknown', path: 'drafts/maybe.inkml' });
    expect(await plugin.create(ctx)).toEqual({ status: 'unknown', operation: 'create', path: 'drafts/maybe.inkml', attachment: undefined, message: undefined });
    expect(host.insertReferenceConditionally).not.toHaveBeenCalled();
  });
  it('keeps an acknowledged file when cancellation occurs during creation', async () => {
    const { host, plugin } = fixture(); const pending = deferred<{ status: 'created'; attachment: Attachment }>();
    vi.mocked(host.createAttachmentConditionally).mockReturnValueOnce(pending.promise);
    const controller = new AbortController(); const result = plugin.create(ctx, { signal: controller.signal });
    await vi.waitFor(() => expect(host.createAttachmentConditionally).toHaveBeenCalled());
    controller.abort(); pending.resolve({ status: 'created', attachment });
    expect(await result).toEqual({ status: 'unlinked', attachment, reason: 'cancelled' });
    expect(host.insertReferenceConditionally).not.toHaveBeenCalled();
  });
  it('respects an acknowledged insertion even when cancellation arrives while it is in flight', async () => {
    const { host, plugin } = fixture(); const pending = deferred<{ status: 'inserted'; occurrenceToken: unknown }>();
    vi.mocked(host.insertReferenceConditionally).mockReturnValueOnce(pending.promise);
    const controller = new AbortController(); const result = plugin.create(ctx, { signal: controller.signal });
    await vi.waitFor(() => expect(host.insertReferenceConditionally).toHaveBeenCalled());
    controller.abort(); pending.resolve({ status: 'inserted', occurrenceToken: 'committed' });
    expect(await result).toEqual({ status: 'created', attachment, occurrenceToken: 'committed' });
  });
  it('aborts pending work on disposal without claiming a completed write was undone', async () => {
    const { host, plugin } = fixture(); const pending = deferred<{ status: 'created'; attachment: Attachment }>();
    vi.mocked(host.createAttachmentConditionally).mockReturnValueOnce(pending.promise);
    const result = plugin.create(ctx); await vi.waitFor(() => expect(host.createAttachmentConditionally).toHaveBeenCalled());
    plugin.dispose(); pending.resolve({ status: 'created', attachment });
    expect(await result).toEqual({ status: 'unlinked', attachment, reason: 'cancelled' });
    expect(await plugin.create(ctx)).toEqual({ status: 'cancelled' });
  });
  it('does not infer file deletion from an emptied edit', async () => {
    const { host, editor, plugin } = fixture();
    vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'emptied' } as never);
    expect(await plugin.edit(ctx, 'occ')).toEqual({ status: 'emptied' });
    expect(host.replaceAttachmentConditionally).not.toHaveBeenCalled(); expect(host.trashAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('confirms deletion before unlinking, and reports a changed file as kept', async () => {
    const { host, plugin } = fixture();
    vi.mocked(host.confirm!).mockResolvedValueOnce(false);
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: true })).toEqual({ status: 'cancelled' });
    expect(host.removeReferenceConditionally).not.toHaveBeenCalled();
    vi.mocked(host.trashAttachmentConditionally!).mockResolvedValueOnce({ status: 'conflict' });
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: true })).toEqual({ status: 'removed', attachment: 'kept', reason: 'conflict' });
  });
  it('reports unknown unlink and trash outcomes without retrying', async () => {
    const { host, plugin } = fixture();
    vi.mocked(host.removeReferenceConditionally!).mockRejectedValueOnce(new Error('response lost'));
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: true })).toMatchObject({ status: 'unknown', operation: 'remove', attachment });
    expect(host.trashAttachmentConditionally).not.toHaveBeenCalled();
    vi.mocked(host.trashAttachmentConditionally!).mockRejectedValueOnce(new Error('response lost'));
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: true })).toMatchObject({ status: 'unknown', operation: 'trash', attachment });
    expect(host.trashAttachmentConditionally).toHaveBeenCalledTimes(1);
  });
});

describe('edit, replay and lifecycle', () => {
  it('updates only through the host CAS with the original occurrence and attachment revision', async () => {
    const { host, editor, plugin } = fixture();
    vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'saved', text: source } as never);
    expect(await plugin.edit(ctx, 'occ')).toEqual({ status: 'saved', attachment });
    const call = vi.mocked(host.replaceAttachmentConditionally!).mock.calls[0];
    expect(call[0]).toBe(ctx); expect(call[1].occurrenceToken).toBe('occ'); expect(call[1].attachment.revision).toBe(attachment.revision);
  });
  it('reports an indeterminate edit write and does not retry', async () => {
    const { host, editor, plugin } = fixture();
    vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'saved', text: source } as never);
    vi.mocked(host.replaceAttachmentConditionally!).mockRejectedValueOnce(new Error('response lost'));
    expect(await plugin.edit(ctx, 'occ')).toMatchObject({ status: 'unknown', operation: 'replace', attachment });
    expect(host.replaceAttachmentConditionally).toHaveBeenCalledTimes(1);
  });
  it('keeps unlink-only available when conditional trash is not supported', async () => {
    const { host, plugin } = fixture(); delete host.trashAttachmentConditionally;
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: true })).toEqual({ status: 'unsupported' });
    expect(host.removeReferenceConditionally).not.toHaveBeenCalled();
    expect(await plugin.remove(ctx, 'occ', { deleteAttachment: false })).toEqual({ status: 'removed', attachment: 'kept' });
  });
  it('previews pressure-sensitive ink and disposes the widgets', async () => {
    const { host, plugin } = fixture();
    const xml = await import('node:fs').then(fs => fs.readFileSync('tests/fixtures/pressure-demo.inkml', 'utf8'));
    vi.mocked(host.readAttachment!).mockResolvedValueOnce({ status: 'read', attachment, content: xml });
    const container = document.createElement('div'); const handle = plugin.mountPreview(container, ctx, 'occ');
    expect(await handle.ready).toEqual({ status: 'ready' });
    expect(container.querySelector('svg path')).not.toBeNull();
    expect(container.querySelector('button[aria-label="Play"]')).not.toBeNull();
    expect(container.querySelector('summary[aria-label="More drawing actions"]')).not.toBeNull();
    handle.dispose(); expect(container.children).toHaveLength(0);
  });
  it('does not render a late read after disposal', async () => {
    const { host, plugin } = fixture(); const pending = deferred<{ status: 'read'; attachment: Attachment; content: string }>();
    vi.mocked(host.readAttachment!).mockReturnValueOnce(pending.promise);
    const container = document.createElement('div'); const handle = plugin.mountPreview(container, ctx, 'occ');
    await vi.waitFor(() => expect(host.readAttachment).toHaveBeenCalled());
    handle.dispose(); pending.resolve({ status: 'read', attachment, content: source });
    expect(await handle.ready).toEqual({ status: 'cancelled' }); expect(container.children).toHaveLength(0);
  });
  it('cleans up the preview on external abort and does not mount after plugin disposal', async () => {
    const { host, plugin } = fixture();
    const container = document.createElement('div'), controller = new AbortController();
    const handle = plugin.mountPreview(container, ctx, 'occ', { signal: controller.signal });
    expect(await handle.ready).toEqual({ status: 'ready' });
    controller.abort(); expect(container.children).toHaveLength(0);
    plugin.dispose(); vi.mocked(host.validateContext).mockClear();
    const closed = plugin.mountPreview(container, ctx, 'occ');
    expect(await closed.ready).toEqual({ status: 'cancelled' });
    expect(host.validateContext).not.toHaveBeenCalled(); expect(container.children).toHaveLength(0);
  });
  it('revokes an editor opened from a preview when that preview is disposed', async () => {
    const { host, editor, plugin } = fixture(); const pending = deferred<{ status: 'saved'; text: string }>();
    const xml = await import('node:fs').then(fs => fs.readFileSync('tests/fixtures/pressure-demo.inkml', 'utf8'));
    vi.mocked(host.readAttachment!).mockResolvedValue({ status: 'read', attachment, content: xml });
    vi.mocked(editor.edit).mockReturnValueOnce(pending.promise as never);
    const container = document.createElement('div'); const handle = plugin.mountPreview(container, ctx, 'occ'); await handle.ready;
    container.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing"]')!.click();
    await vi.waitFor(() => expect(editor.edit).toHaveBeenCalled());
    handle.dispose(); pending.resolve({ status: 'saved', text: source });
    await vi.waitFor(() => expect(vi.mocked(editor.edit).mock.results[0].value).resolves.toEqual({ status: 'saved', text: source }));
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(host.replaceAttachmentConditionally).not.toHaveBeenCalled();
  });
  it('reports an indeterminate dispatched write even after its preview is disposed', async () => {
    const { host, editor, plugin } = fixture(); const pending = deferred<{ status: 'unknown'; path: string }>();
    const xml = await import('node:fs').then(fs => fs.readFileSync('tests/fixtures/pressure-demo.inkml', 'utf8'));
    vi.mocked(host.readAttachment!).mockResolvedValue({ status: 'read', attachment, content: xml });
    vi.mocked(editor.edit).mockResolvedValueOnce({ status: 'saved', text: source } as never);
    vi.mocked(host.replaceAttachmentConditionally!).mockReturnValueOnce(pending.promise);
    const container = document.createElement('div'), handle = plugin.mountPreview(container, ctx, 'occ'); await handle.ready;
    container.querySelector<HTMLButtonElement>('button[aria-label="Edit drawing"]')!.click();
    await vi.waitFor(() => expect(host.replaceAttachmentConditionally).toHaveBeenCalled());
    handle.dispose(); pending.resolve({ status: 'unknown', path: attachment.path });
    await vi.waitFor(() => expect(host.reportResult).toHaveBeenCalledWith(expect.objectContaining({ status: 'unknown', operation: 'replace', path: attachment.path })));
  });
  it('does not offer file deletion when the host lacks a conditional trash capability', async () => {
    const { host, plugin } = fixture(); delete host.trashAttachmentConditionally;
    const container = document.createElement('div'), handle = plugin.mountPreview(container, ctx, 'occ'); await handle.ready;
    expect(container.textContent).toContain('Remove from note');
    expect(container.textContent).not.toContain('delete file');
    handle.dispose();
  });
  it('flattens to a copy and preserves a created copy if insertion conflicts', async () => {
    const { host, plugin } = fixture();
    const xml = await import('node:fs').then(fs => fs.readFileSync('tests/fixtures/pressure-demo.inkml', 'utf8'));
    vi.mocked(host.readAttachment!).mockResolvedValueOnce({ status: 'read', attachment, content: xml });
    vi.mocked(host.insertCopyReferenceConditionally!).mockResolvedValueOnce({ status: 'conflict' });
    expect(await plugin.flatten(ctx, 'occ', { mode: 'copy' })).toEqual({ status: 'unlinked', attachment, reason: 'conflict' });
    expect(host.trashAttachmentConditionally).not.toHaveBeenCalled();
  });
});
