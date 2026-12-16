import { fromInkml } from '@inkcommons/core';
import { drawingFormat, drawingSvg, drawingStatus } from '@inkcommons/core/editor/host';
import type { EditResult, InkContext, InkHost, RemoveResult } from './host';
import { ReplayControls } from './replay-controls';
import { surface, render } from './surface';
import { requireSafeSvg } from './safe-svg';

export interface PreviewOptions {
  signal?: AbortSignal;
  crop?: boolean;
  padding?: number;
  icon?: (element: HTMLElement, name: string) => void;
  onResult?: (result: EditResult | RemoveResult) => void;
}
interface PreviewInternalOptions extends PreviewOptions {
  edit?: (signal: AbortSignal) => Promise<EditResult>;
  remove?: (deleteAttachment: boolean, signal: AbortSignal) => Promise<RemoveResult>;
}
export interface PreviewHandle {
  readonly ready: Promise<{ status: 'ready' | 'cancelled' | 'unsupported' | 'failed'; message?: string }>;
  dispose(): void;
}

/** Read-only rendering; file and note writes are performed only by plugin commands. */
export function mountPreview(host: InkHost, container: HTMLElement, context: InkContext, occurrence: unknown, options: PreviewInternalOptions = {}): PreviewHandle {
  const controller = new AbortController();
  let disposed = false, replay: ReplayControls | null = null, url: string | null = null;
  const abort = () => controller.abort();
  const doc = container.ownerDocument;
  const root = doc.createElement('div'); root.className = 'inkcommons-widget';
  container.appendChild(root);
  const release = (): void => {
    if (disposed) return;
    disposed = true; options.signal?.removeEventListener('abort', abort);
    replay?.destroy(); replay = null; if (url) URL.revokeObjectURL(url); url = null; root.remove();
  };
  controller.signal.addEventListener('abort', release, { once: true });
  if (options.signal?.aborted) abort(); else options.signal?.addEventListener('abort', abort, { once: true });
  const ready: PreviewHandle['ready'] = (async () => {
    if (controller.signal.aborted) return { status: 'cancelled' };
    if (!host.readAttachment) return { status: 'unsupported' };
    try {
      const valid = await host.validateContext(context, { signal: controller.signal });
      if (controller.signal.aborted) return { status: 'cancelled' };
      if (valid.status !== 'valid') return { status: valid.status === 'cancelled' ? 'cancelled' : 'failed', message: valid.message };
      const input = await host.readAttachment(context, occurrence, { signal: controller.signal });
      if (controller.signal.aborted) return { status: 'cancelled' };
      if (input.status !== 'read') return { status: input.status === 'cancelled' ? 'cancelled' : 'failed', message: input.message };
      const source = input.content;
      if (source.length > 4_000_000 || /<!DOCTYPE/i.test(source)) throw new Error('Unsupported or oversized drawing.');
      const format = drawingFormat(source);
      if (format === 'inkml') {
        const drawing = fromInkml(source, { preserveCoordinates: true, minWidth: 1200, minHeight: 800 });
        if (!drawing.shapes.length) { const warning = doc.createElement('p'); warning.className = 'inkcommons-warning'; warning.textContent = 'This InkML sketch is empty.'; root.append(warning); }
        else {
          const canvas = doc.createElement('div'); canvas.className = 'inkcommons-picture';
          const svg = surface(drawing, { crop: options.crop ?? true, padding: options.padding }, doc); canvas.append(svg); root.append(canvas);
          const controls = doc.createElement('div'); root.append(controls);
          replay = new ReplayControls(controls, drawing, current => render(svg, current), options.icon);
        }
      } else if (format === 'svg') {
        requireSafeSvg(source);
        if (await drawingStatus(source) !== 'drawing') return { status: 'unsupported' };
        const picture = await drawingSvg(source);
        if (controller.signal.aborted) return { status: 'cancelled' };
        if (!picture) return { status: 'unsupported' };
        requireSafeSvg(picture);
        url = URL.createObjectURL(new Blob([picture], { type: 'image/svg+xml' }));
        const image = doc.createElement('img'); image.alt = 'Drawing'; image.src = url; root.append(image);
        const warning = doc.createElement('p'); warning.className = 'inkcommons-warning'; warning.textContent = 'Composite replay is not available.'; root.append(warning);
      } else return { status: 'unsupported' };
      if (controller.signal.aborted || disposed) return { status: 'cancelled' };
      const report = async (operation: Promise<EditResult | RemoveResult>): Promise<void> => {
        let result: EditResult | RemoveResult;
        try { result = await operation; }
        catch (error) { result = { status: 'failed', message: error instanceof Error ? error.message : String(error) }; }
        // Report even if the widget has gone away: a late write can be unlinked or unknown.
        try { options.onResult?.(result); } catch { /* Reporting cannot change the operation outcome. */ }
      };
      if (options.edit && host.replaceAttachmentConditionally) {
        const edit = doc.createElement('button'); edit.type = 'button'; edit.className = 'inkcommons-action';
        edit.setAttribute('aria-label', 'Edit drawing'); edit.title = 'Edit drawing'; edit.textContent = '✎';
        edit.addEventListener('click', () => { void report(options.edit!(controller.signal)); }); root.append(edit);
      }
      if (options.remove && host.removeReferenceConditionally) {
        const details = doc.createElement('details'); details.className = 'inkcommons-menu';
        const summary = doc.createElement('summary'); summary.setAttribute('aria-label', 'More drawing actions'); summary.title = 'More drawing actions'; summary.textContent = '⋯'; details.append(summary);
        const add = (label: string, deleteAttachment: boolean): void => {
          const item = doc.createElement('button'); item.type = 'button'; item.textContent = label;
          item.addEventListener('click', () => { details.open = false; void report(options.remove!(deleteAttachment, controller.signal)); }); details.append(item);
        };
        add('Remove from note', false);
        if (host.trashAttachmentConditionally && host.confirm) add('Remove from note and delete file', true);
        root.append(details);
      }
      return { status: 'ready' };
    } catch (error) { return controller.signal.aborted ? { status: 'cancelled' } : { status: 'failed', message: error instanceof Error ? error.message : String(error) }; }
  })();
  return { ready, dispose() { controller.abort(); release(); } };
}
