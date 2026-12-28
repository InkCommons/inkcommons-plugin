import type { RecognitionInk } from '@inkcommons/core';
import type { FormulaEditResult, InkHost } from '../host';
import type { FormulaInk, FormulaSession } from './session';

export interface FormulaPreviewOptions {
  signal?: AbortSignal;
  onResult?: (result: FormulaEditResult) => void;
}
export interface FormulaPreviewHandle {
  /** Settles after the first render of the reading. */
  readonly ready: Promise<{ status: 'ready' | 'cancelled'; rendered: 'host' | 'latex' }>;
  dispose(): void;
}

const svgNs = 'http://www.w3.org/2000/svg';

/**
 * Read-only view of a formula session: the region's strokes, with the focused symbol's strokes
 * highlighted and unexplained ink marked, the host's rendering (or the LaTeX), the candidates and
 * one symbol's alternatives. Note changes happen only through the explicit edit action.
 */
export function mountFormulaPreview(session: FormulaSession, host: InkHost, ink: RecognitionInk, container: HTMLElement, options: FormulaPreviewOptions = {}): FormulaPreviewHandle {
  const doc = container.ownerDocument;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort(); else options.signal?.addEventListener('abort', abort, { once: true });
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;
  };
  const root = el('div', 'inkcommons-formula');
  container.append(root);

  // Strokes of the region, in document coordinates.
  const svg = doc.createElementNS(svgNs, 'svg');
  svg.setAttribute('class', 'inkcommons-formula-ink'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'Handwritten formula');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const trace of session.strokes) for (const p of ink[trace] ?? []) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  const size = Math.max(maxX - minX, maxY - minY, 1), pad = size * 0.08 + 2;
  if (Number.isFinite(minX)) svg.setAttribute('viewBox', `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  const width = String(size / 60 + 1);
  const line = (trace: number, start: number, end: number, className: string) => {
    const points = (ink[trace] ?? []).slice(start, end);
    if (!points.length) return null;
    const path = doc.createElementNS(svgNs, 'polyline');
    path.setAttribute('class', className); path.setAttribute('data-trace', String(trace));
    path.setAttribute('points', (points.length === 1 ? [points[0], points[0]] : points).map(p => `${p.x},${p.y}`).join(' '));
    path.setAttribute('fill', 'none'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    path.setAttribute('stroke-width', width);
    return path;
  };
  for (const trace of session.strokes) { const path = line(trace, 0, Infinity, 'inkcommons-formula-stroke'); if (path) svg.append(path); }
  const overlay = doc.createElementNS(svgNs, 'g'); svg.append(overlay);
  root.append(svg);

  const rendering = el('div', 'inkcommons-formula-rendering'); rendering.setAttribute('aria-live', 'polite');
  const candidates = el('div', 'inkcommons-formula-candidates');
  const symbols = el('div', 'inkcommons-formula-symbols'); symbols.setAttribute('role', 'group'); symbols.setAttribute('aria-label', 'Symbols');
  const alternatives = el('div', 'inkcommons-formula-alternatives'); alternatives.setAttribute('role', 'group'); alternatives.setAttribute('aria-label', 'Alternatives');
  const actions = el('div', 'inkcommons-formula-actions');
  const status = el('p', 'inkcommons-formula-status'); status.setAttribute('role', 'status');
  root.append(rendering, candidates, symbols, alternatives, actions, status);

  let focused: number | null = null;
  let renderToken = 0;
  let firstRender: (value: { status: 'ready' | 'cancelled'; rendered: 'host' | 'latex' }) => void;
  const ready = new Promise<{ status: 'ready' | 'cancelled'; rendered: 'host' | 'latex' }>(resolve => { firstRender = resolve; });

  const highlight = (ranges: readonly FormulaInk[], className: string) => { for (const r of ranges) { const path = line(r.trace, r.start, r.end, className); if (path) overlay.append(path); } };
  const button = (label: string, title: string, onClick: () => void) => {
    const b = el('button', 'inkcommons-action', label); b.type = 'button'; b.title = title; b.setAttribute('aria-label', title);
    b.addEventListener('click', onClick); return b;
  };
  const fallback = (latex: string) => { const code = el('code', 'inkcommons-formula-latex', latex); rendering.replaceChildren(code); };

  const render = async (): Promise<void> => {
    const token = ++renderToken;
    const reading = session.reading();
    let used: 'host' | 'latex' = 'latex';
    const renderer = host.formula?.renderFormula;
    if (!renderer) fallback(reading.latex);
    else {
      try {
        const out = await renderer({ latex: reading.latex, ...(reading.mathml ? { mathml: reading.mathml } : {}), document: doc }, { signal: controller.signal });
        // A later change or disposal owns the view now.
        if (token !== renderToken || controller.signal.aborted) return;
        if (out.status === 'rendered') { rendering.replaceChildren(out.element); used = 'host'; }
        else fallback(reading.latex);
      } catch {
        if (token !== renderToken || controller.signal.aborted) return;
        fallback(reading.latex);
      }
    }
    firstRender({ status: 'ready', rendered: used });
  };

  const draw = (): void => {
    if (controller.signal.aborted) return;
    const reading = session.reading();
    overlay.replaceChildren();
    highlight(reading.unassigned, 'inkcommons-formula-unassigned');
    if (focused !== null && reading.symbols[focused]) highlight(reading.symbols[focused].ink, 'inkcommons-formula-highlight');
    candidates.replaceChildren();
    if (reading.candidates > 1) {
      const select = el('select'); select.setAttribute('aria-label', 'Reading');
      for (let i = 0; i < reading.candidates; i++) {
        const option = el('option', undefined, `${i + 1}. ${session.result.candidates[i].latex}`); option.value = String(i); option.selected = i === reading.candidate; select.append(option);
      }
      select.addEventListener('change', () => { focused = null; session.select(Number(select.value)); });
      candidates.append(select);
    }
    symbols.replaceChildren(...reading.symbols.map(symbol => {
      const b = button(symbol.label, `Symbol ${symbol.index + 1}: ${symbol.label}${symbol.corrected ? ` (read as ${symbol.original})` : ''}`, () => { focused = focused === symbol.index ? null : symbol.index; draw(); });
      b.setAttribute('aria-pressed', String(focused === symbol.index));
      if (symbol.corrected) b.classList.add('is-corrected');
      return b;
    }));
    alternatives.replaceChildren();
    if (focused !== null && reading.symbols[focused]) {
      const symbol = reading.symbols[focused];
      const labels = [...(symbol.corrected ? [symbol.original] : []), ...symbol.alternatives.map(a => a.label).filter(l => l !== symbol.label)];
      for (const label of labels) {
        alternatives.append(button(label, `Replace ${symbol.label} with ${label}`, () => {
          const change = session.correct(symbol.index, label);
          status.textContent = change.status === 'changed' ? '' : change.reason === 'layout' ? 'This symbol does not fit the layout.' : 'This reading cannot be corrected.';
        }));
      }
      if (!labels.length) alternatives.append(el('span', undefined, 'No alternative.'));
    }
    actions.replaceChildren();
    actions.append(button('↶', 'Undo correction', () => { session.undo(); }));
    (actions.lastChild as HTMLButtonElement).disabled = session.closed;
    if (host.formula?.editFormula && host.formula.insertFormulaConditionally) {
      const edit = button('✎', 'Edit equation', () => {
        edit.disabled = true;
        void session.edit({ signal: controller.signal }).then(result => {
          status.textContent = result.status === 'inserted' ? 'Equation inserted.' : result.status === 'cancelled' ? '' : result.status === 'unknown' ? 'The equation may have been inserted. Check the note.' : 'Nothing was inserted.';
          // Report even if the preview has gone away: an insertion can be unknown.
          try { host.formula?.reportResult?.(result); } catch { /* Reporting cannot change the outcome. */ }
          try { options.onResult?.(result); } catch { /* Same. */ }
          if (!controller.signal.aborted) draw();
        });
      });
      edit.disabled = session.closed;
      actions.append(edit);
    }
    if (session.closed && !status.textContent) status.textContent = 'This reading is no longer current.';
  };

  const unsubscribe = session.subscribe(() => { draw(); void render(); });
  const release = () => { unsubscribe(); options.signal?.removeEventListener('abort', abort); root.remove(); firstRender({ status: 'cancelled', rendered: 'latex' }); };
  controller.signal.addEventListener('abort', release, { once: true });
  if (controller.signal.aborted) release(); else { draw(); void render(); }
  return { ready, dispose: abort };
}
