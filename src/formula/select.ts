import type { RecognitionInk } from '@inkcommons/core';

const svgNs = 'http://www.w3.org/2000/svg';
type Point = { readonly x: number; readonly y: number };

/** Whether a point is inside a loop, by the even-odd rule. */
function inside(p: Point, loop: readonly Point[]): boolean {
  let result = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}

/**
 * Trace ordinals of the strokes a lasso loop takes, as the shared editor's lasso does: the strokes
 * with at least half of their points inside the loop, in document order. `strokes` limits the
 * choice, every non-empty trace by default. A loop has three points at least.
 */
export function strokesInLoop(ink: RecognitionInk, loop: readonly Point[], strokes?: readonly number[]): number[] {
  if (loop.length < 3) return [];
  const pool = strokes ? [...new Set(strokes)].sort((a, b) => a - b) : ink.map((_, i) => i);
  return pool.filter(i => { const points = ink[i] ?? []; return points.length > 0 && points.filter(p => inside(p, loop)).length * 2 >= points.length; });
}

/**
 * Let the writer choose the strokes of a formula: a loop drawn with a pointer, a click on a
 * stroke, or the keyboard. Resolves with trace ordinals in writing order, the order of a stored
 * region when the selection is exactly that region, or null when the writer cancels or the
 * signal aborts. The view is removed when it settles.
 */
export function mountStrokeSelection(container: HTMLElement, ink: RecognitionInk, options: { regions: readonly (readonly number[])[]; strokes?: readonly number[]; signal: AbortSignal }): Promise<number[] | null> {
  const doc = container.ownerDocument;
  const available = ink.flatMap((points, i) => points.length ? [i] : []);
  const regionOf = new Map<number, number>();
  options.regions.forEach((region, r) => { for (const s of region) regionOf.set(s, r); });
  const selected = new Set((options.strokes ?? []).filter(s => available.includes(s)));
  let cursor: number | null = null;
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string) => {
    const node = doc.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node;
  };
  const root = el('div', 'inkcommons-formula-select');
  root.setAttribute('role', 'group'); root.setAttribute('aria-label', 'Choose the strokes of a formula');
  const help = el('p', 'inkcommons-formula-help', 'Draw a loop around the strokes of the formula, or click a stroke. Hold Shift to add to the selection.');

  const svg = doc.createElementNS(svgNs, 'svg');
  svg.setAttribute('class', 'inkcommons-formula-ink'); svg.setAttribute('role', 'group'); svg.setAttribute('tabindex', '0');
  svg.setAttribute('aria-label', 'Drawing. Arrow keys move between strokes, Space selects a stroke, Enter reads the selection.');
  svg.setAttribute('aria-keyshortcuts', 'ArrowLeft ArrowRight Home End Space Enter Escape Control+A');
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const i of available) for (const p of ink[i]) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
  const size = Math.max(maxX - minX, maxY - minY, 1), pad = size * 0.05 + 2;
  if (Number.isFinite(minX)) svg.setAttribute('viewBox', `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  const width = size / 120 + 1;
  const polyline = (points: readonly Point[], className: string, strokeWidth: number) => {
    const path = doc.createElementNS(svgNs, 'polyline');
    path.setAttribute('class', className);
    path.setAttribute('points', (points.length === 1 ? [points[0], points[0]] : points).map(p => `${p.x},${p.y}`).join(' '));
    path.setAttribute('fill', 'none'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round'); path.setAttribute('stroke-width', String(strokeWidth));
    return path;
  };
  const paths = new Map<number, SVGPolylineElement>();
  const hits = doc.createElementNS(svgNs, 'g');
  for (const i of available) {
    const path = polyline(ink[i], 'inkcommons-formula-stroke', width); path.setAttribute('data-trace', String(i));
    if (regionOf.has(i)) path.classList.add('is-region');
    paths.set(i, path); svg.append(path);
    const hit = polyline(ink[i], 'inkcommons-formula-target', width * 6); hit.setAttribute('data-trace', String(i)); hit.setAttribute('stroke', 'transparent');
    hits.append(hit);
  }
  const overlay = doc.createElementNS(svgNs, 'g');
  svg.append(overlay, hits);

  const hint = el('p', 'inkcommons-formula-hint'); hint.setAttribute('aria-live', 'polite');
  const stored = el('div', 'inkcommons-formula-regions'); stored.setAttribute('role', 'group'); stored.setAttribute('aria-label', 'Stored formulas');
  const actions = el('div', 'inkcommons-formula-actions');
  const status = el('p', 'inkcommons-formula-status'); status.setAttribute('role', 'status');
  const button = (label: string, onClick: () => void) => { const b = el('button', 'inkcommons-action', label); b.type = 'button'; b.addEventListener('click', onClick); return b; };
  options.regions.forEach((region, r) => stored.append(button(`Stored formula ${r + 1}`, () => { selected.clear(); for (const s of region) selected.add(s); paint(); })));
  const read = button('Read formula', () => confirm());
  actions.append(button('Select all', () => { for (const s of available) selected.add(s); paint(); }), button('Clear', () => { selected.clear(); paint(); }), read, button('Cancel', () => settle(null)));
  root.append(help, svg, hint, ...(options.regions.length ? [stored] : []), actions, status);
  container.append(root);

  /** The selection in writing order, or the stored region it is, or null when it cuts one. */
  const strokes = (): number[] | null => {
    const list = available.filter(s => selected.has(s));
    const touched = new Set(list.flatMap(s => regionOf.has(s) ? [regionOf.get(s)!] : []));
    for (const r of touched) {
      const region = options.regions[r];
      if (region.length === list.length && region.every(s => selected.has(s))) return [...region];
      if (!region.every(s => selected.has(s))) return null;
    }
    // Every touched region is whole but the selection holds more: it overlaps.
    return touched.size ? null : list;
  };
  const describe = () => {
    hint.textContent = cursor === null ? '' : `Stroke ${cursor + 1} of ${available.length}${selected.has(available[cursor]) ? ', selected' : ''}`;
  };
  const paint = () => {
    for (const [i, path] of paths) path.classList.toggle('is-selected', selected.has(i));
    overlay.replaceChildren();
    if (cursor !== null) { const path = polyline(ink[available[cursor]], 'inkcommons-formula-cursor', width * 2.5); overlay.append(path); }
    const list = strokes();
    read.disabled = !list?.length;
    status.textContent = !selected.size ? 'No stroke selected.' : list ? `${list.length} ${list.length === 1 ? 'stroke' : 'strokes'} selected.` : 'The selection cuts a stored formula. Select all of its strokes or none.';
    describe();
  };

  let resolve!: (value: number[] | null) => void;
  const result = new Promise<number[] | null>(r => { resolve = r; });
  let settled = false;
  const settle = (value: number[] | null) => {
    if (settled) return;
    settled = true; options.signal.removeEventListener('abort', abort); root.remove(); resolve(value);
  };
  const abort = () => settle(null);
  const confirm = () => { const list = strokes(); if (list?.length) settle(list); };

  // Pointer: a loop selects what it surrounds, a tap toggles one stroke.
  const toSvg = (event: PointerEvent): Point | null => {
    const matrix = svg.getScreenCTM?.();
    if (!matrix || typeof DOMPoint === 'undefined') return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };
  let drag: { id: number; start: { x: number; y: number }; loop: Point[]; path: SVGPolylineElement | null; moved: boolean } | null = null;
  svg.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag) return;
    const p = toSvg(event);
    drag = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, loop: p ? [p] : [], path: null, moved: false };
    try { svg.setPointerCapture(event.pointerId); } catch { /* Not every pointer can be captured. */ }
    // Keep the page from scrolling or selecting text, and keep keyboard focus here.
    event.preventDefault(); (svg as unknown as HTMLElement).focus({ preventScroll: true });
  });
  svg.addEventListener('pointermove', event => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 6) return;
    drag.moved = true;
    const p = toSvg(event); if (!p) return;
    drag.loop.push(p);
    drag.path?.remove(); drag.path = polyline([...drag.loop, drag.loop[0]], 'inkcommons-formula-lasso', width); overlay.append(drag.path);
  });
  const end = (event: PointerEvent, cancelled: boolean) => {
    if (!drag || event.pointerId !== drag.id) return;
    const done = drag; drag = null; done.path?.remove();
    if (cancelled) return;
    const add = event.shiftKey || event.ctrlKey || event.metaKey;
    if (!done.moved) {
      const node = typeof (event.target as Element | null)?.closest === 'function' ? (event.target as Element).closest('[data-trace]') : null;
      const trace = node ? Number(node.getAttribute('data-trace')) : NaN;
      if (available.includes(trace)) { if (selected.has(trace)) selected.delete(trace); else selected.add(trace); }
      else if (!add) selected.clear();
    } else {
      const picked = strokesInLoop(ink, done.loop, available);
      if (!add) selected.clear();
      for (const s of picked) selected.add(s);
    }
    paint();
  };
  svg.addEventListener('pointerup', event => end(event, false));
  svg.addEventListener('pointercancel', event => end(event, true));
  svg.addEventListener('keydown', event => {
    const last = available.length - 1;
    const move = (next: number) => { cursor = Math.max(0, Math.min(last, next)); paint(); };
    if (!available.length) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') move(cursor === null ? 0 : cursor + 1);
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') move(cursor === null ? last : cursor - 1);
    else if (event.key === 'Home') move(0);
    else if (event.key === 'End') move(last);
    else if (event.key === ' ' && cursor !== null) { const s = available[cursor]; if (selected.has(s)) selected.delete(s); else selected.add(s); paint(); }
    else if ((event.key === 'a' || event.key === 'A') && (event.ctrlKey || event.metaKey)) { for (const s of available) selected.add(s); paint(); }
    else if (event.key === 'Enter') confirm();
    else if (event.key === 'Escape') settle(null);
    else return;
    event.preventDefault();
  });
  svg.addEventListener('blur', () => { cursor = null; paint(); });

  if (options.signal.aborted) settle(null); else { options.signal.addEventListener('abort', abort, { once: true }); paint(); }
  return result;
}
