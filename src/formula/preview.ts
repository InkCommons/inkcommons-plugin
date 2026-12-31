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
 *
 * Ink and symbols are linked both ways. Hovering a stroke, or moving to it with the arrow keys,
 * marks the symbol that owns it in the symbol list and in the rendering; clicking it, Enter or
 * Space focuses that symbol. When the host's rendering keeps the `data-symbol` attributes of the
 * MathML, hovering or clicking a rendered symbol does the same for its ink.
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
  svg.setAttribute('class', 'inkcommons-formula-ink'); svg.setAttribute('role', 'group'); svg.setAttribute('tabindex', '0');
  svg.setAttribute('aria-label', 'Handwritten formula. Arrow keys move between strokes, Enter selects the symbol of a stroke.');
  svg.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Home End Enter Space Escape');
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
  // Wide transparent copies of each symbol's ink, on top, to point at a symbol.
  const targets = doc.createElementNS(svgNs, 'g'); targets.setAttribute('class', 'inkcommons-formula-targets'); svg.append(targets);
  const hint = el('p', 'inkcommons-formula-hint'); hint.setAttribute('aria-live', 'polite');
  root.append(svg, hint);

  const rendering = el('div', 'inkcommons-formula-rendering'); rendering.setAttribute('aria-live', 'polite');
  const candidates = el('div', 'inkcommons-formula-candidates');
  const symbols = el('div', 'inkcommons-formula-symbols'); symbols.setAttribute('role', 'group'); symbols.setAttribute('aria-label', 'Symbols');
  const alternatives = el('div', 'inkcommons-formula-alternatives'); alternatives.setAttribute('role', 'group'); alternatives.setAttribute('aria-label', 'Alternatives');
  const actions = el('div', 'inkcommons-formula-actions');
  const status = el('p', 'inkcommons-formula-status'); status.setAttribute('role', 'status');
  root.append(rendering, candidates, symbols, alternatives, actions, status);

  let focused: number | null = null;
  /** Symbols pointed at in the ink or the rendering, not selected. */
  let hovered: readonly number[] = [];
  /** Keyboard position in the region's strokes. */
  let cursor: number | null = null;
  let renderToken = 0;
  let firstRender: (value: { status: 'ready' | 'cancelled'; rendered: 'host' | 'latex' }) => void;
  const ready = new Promise<{ status: 'ready' | 'cancelled'; rendered: 'host' | 'latex' }>(resolve => { firstRender = resolve; });

  const highlight = (ranges: readonly FormulaInk[], className: string, into: Element = overlay) => {
    for (const r of ranges) { const path = line(r.trace, r.start, r.end, className); if (path) into.append(path); }
  };
  const owners = (trace: number) => session.reading().symbols.filter(s => s.ink.some(r => r.trace === trace)).map(s => s.index);
  /** A symbol index of the current reading named by `data-symbol` on `target` or an ancestor inside `scope`. */
  const symbolAt = (target: EventTarget | null, scope: Element): number | null => {
    const node = target && typeof (target as Element).closest === 'function' ? (target as Element).closest('[data-symbol]') : null;
    if (!node || !scope.contains(node)) return null;
    const value = node.getAttribute('data-symbol') ?? '';
    const index = /^\d+$/.test(value) ? Number(value) : -1;
    return session.reading().symbols[index] ? index : null;
  };
  const one = (index: number | null): number[] => index === null ? [] : [index];
  const sameList = (a: readonly number[], b: readonly number[]) => a.length === b.length && a.every((x, i) => x === b[i]);
  const paint = (): void => {
    if (controller.signal.aborted) return;
    const reading = session.reading();
    overlay.replaceChildren();
    highlight(reading.unassigned, 'inkcommons-formula-unassigned');
    for (const index of hovered) if (index !== focused && reading.symbols[index]) highlight(reading.symbols[index].ink, 'inkcommons-formula-hover');
    if (focused !== null && reading.symbols[focused]) highlight(reading.symbols[focused].ink, 'inkcommons-formula-highlight');
    const trace = cursor === null ? undefined : session.strokes[cursor];
    if (trace !== undefined) { const path = line(trace, 0, Infinity, 'inkcommons-formula-cursor'); if (path) overlay.append(path); }
    for (const b of symbols.querySelectorAll('button')) b.classList.toggle('is-linked', hovered.includes(Number(b.getAttribute('data-symbol'))));
    for (const node of rendering.querySelectorAll('[data-symbol]')) {
      const index = symbolAt(node, rendering);
      node.classList.toggle('inkcommons-formula-linked', index !== null && (index === focused || hovered.includes(index)));
    }
  };
  const hover = (next: readonly number[]) => { if (!sameList(next, hovered)) { hovered = next; paint(); } };
  const choose = (index: number | null) => { focused = index !== null && focused === index ? null : index; draw(); };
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
        if (out.status === 'rendered') { rendering.replaceChildren(out.element); used = 'host'; paint(); }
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
    const active = doc.activeElement, again = active && symbols.contains(active) ? active.getAttribute('data-symbol') : null;
    targets.replaceChildren();
    for (const symbol of reading.symbols) {
      const before = targets.childElementCount;
      highlight(symbol.ink, 'inkcommons-formula-target', targets);
      for (const path of [...targets.children].slice(before)) {
        path.setAttribute('data-symbol', String(symbol.index)); path.setAttribute('stroke', 'transparent'); path.setAttribute('stroke-width', String(Number(width) * 5));
      }
    }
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
      const b = button(symbol.label, `Symbol ${symbol.index + 1}: ${symbol.label}${symbol.corrected ? ` (read as ${symbol.original})` : ''}`, () => choose(symbol.index));
      b.setAttribute('aria-pressed', String(focused === symbol.index)); b.setAttribute('data-symbol', String(symbol.index));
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
    if (again !== null) symbols.querySelector<HTMLElement>(`button[data-symbol="${again}"]`)?.focus();
    paint();
  };

  // Ink to symbol.
  svg.addEventListener('pointerover', event => hover(one(symbolAt(event.target, targets))));
  svg.addEventListener('pointerleave', () => hover(cursor === null ? [] : owners(session.strokes[cursor])));
  svg.addEventListener('click', event => { const index = symbolAt(event.target, targets); if (index !== null) choose(index); });
  const describe = () => {
    if (cursor === null) { hint.textContent = ''; return; }
    const reading = session.reading(), own = owners(session.strokes[cursor]);
    hint.textContent = `Stroke ${cursor + 1} of ${session.strokes.length}: ${own.length ? own.map(i => reading.symbols[i].label).join(', ') : 'not part of a symbol'}`;
  };
  svg.addEventListener('keydown', event => {
    const last = session.strokes.length - 1;
    const move = (next: number) => { cursor = Math.max(0, Math.min(last, next)); hovered = owners(session.strokes[cursor]); describe(); paint(); };
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(cursor === null ? 0 : cursor + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(cursor === null ? last : cursor - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(last);
    else if ((event.key === 'Enter' || event.key === ' ') && cursor !== null) { const own = owners(session.strokes[cursor]); if (own.length) choose(own[0]); }
    else if (event.key === 'Escape' && cursor !== null) { cursor = null; hovered = []; describe(); paint(); }
    else return;
    event.preventDefault();
  });
  svg.addEventListener('blur', () => { cursor = null; hovered = []; describe(); paint(); });

  // Rendered symbol to ink, for a host rendering that keeps `data-symbol`.
  const renderedHover = (event: Event) => hover(one(symbolAt(event.target, rendering)));
  rendering.addEventListener('pointerover', renderedHover);
  rendering.addEventListener('focusin', renderedHover);
  rendering.addEventListener('pointerleave', () => hover([]));
  rendering.addEventListener('focusout', () => hover([]));
  rendering.addEventListener('click', event => { const index = symbolAt(event.target, rendering); if (index !== null) choose(index); });

  const unsubscribe = session.subscribe(() => { hovered = []; describe(); draw(); void render(); });
  const release = () => { unsubscribe(); options.signal?.removeEventListener('abort', abort); root.remove(); firstRender({ status: 'cancelled', rendered: 'latex' }); };
  controller.signal.addEventListener('abort', release, { once: true });
  if (controller.signal.aborted) release(); else { draw(); void render(); }
  return { ready, dispose: abort };
}
