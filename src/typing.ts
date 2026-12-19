import { callout, contentType, editingCell, tableCell, widgetType } from './typing-elements';
import bytes from '../vendor/cursive.wasm';

export const hands = [
  'everyday',
  'connected',
  'anglaise',
  'ronde',
  'manuscript',
] as const;
export type Hand = (typeof hands)[number];
export const capitalModes = ['sentence', 'word', 'always', 'never'] as const;
export type OrnateCapitals = (typeof capitalModes)[number];
export const timings = ['letter', 'lift', 'word'] as const;
export type MarkTiming = (typeof timings)[number];
function timing(value: unknown): MarkTiming {
  return timings.find((t) => t === value) ?? 'lift';
}
type ContentType = 'paragraphs' | 'lists' | 'tasks' | 'quotes' | 'headings' | 'tables' | 'callouts' | 'footnotes';
// Typed explicitly so that the declarations do not keep this constant only for its type.
const elementDefaults: Readonly<Record<ContentType, true>> = Object.freeze({
  paragraphs: true,
  lists: true,
  tasks: true,
  quotes: true,
  headings: true,
  tables: true,
  callouts: true,
  footnotes: true,
});

export type TypingElements = Record<ContentType, boolean>;

function typingElements(input: unknown): TypingElements {
  const values = input && typeof input === 'object' ? input : {};
  const elements: TypingElements = { ...elementDefaults };
  for (const key of Object.keys(elements) as ContentType[]) {
    elements[key] = (values as Partial<TypingElements>)[key] !== false;
  }
  return elements;
}

export interface TypingOptions {
  accents: MarkTiming;
  dots: MarkTiming;
  tBars: MarkTiming;
  enabled: boolean;
  animate: boolean;
  hand: Hand;
  ornateCapitals: OrnateCapitals;
  speed: number;
  left: boolean;
  pen: boolean;
  links: boolean;
  elements: TypingElements;
}
export const defaults: Readonly<TypingOptions> = Object.freeze({
  accents: 'lift',
  dots: 'lift',
  tBars: 'lift',
  enabled: false,
  animate: true,
  hand: 'connected',
  ornateCapitals: 'sentence',
  speed: 1,
  left: false,
  pen: false,
  links: false,
  elements: elementDefaults,
});
export function typingOptions(input: unknown): TypingOptions {
  const opts = (
    input && typeof input === 'object' ? input : {}
  ) as Partial<TypingOptions>;
  return {
    accents: timing(opts.accents),
    dots: timing(opts.dots),
    tBars: timing(opts.tBars),
    enabled: opts.enabled === true,
    animate: opts.animate !== false,
    ornateCapitals: capitalModes.find((m) => m === opts.ornateCapitals) ?? defaults.ornateCapitals,
    hand: hands.find((h) => h === opts.hand) ?? defaults.hand,
    speed:
      typeof opts.speed === 'number' && opts.speed >= 0.25 && opts.speed <= 4
        ? opts.speed
        : 1,
    left: opts.left === true,
    pen: opts.pen === true,
    links: opts.links === true,
    elements: typingElements(opts.elements),
  };
}

interface Engine {
  memory: WebAssembly.Memory;
  input(): number;
  preset(id: number): number;
  set_writer(...args: number[]): number;
  capital_after(context: number, scalar: number): number;
  layout(...args: number[]): number;
  points(): number;
  set_marks(bits: number): number;
  mark_timings(): number;
}
let compiled: Promise<Engine> | undefined;
function loadEngine(): Promise<Engine> {
  return (compiled ??= WebAssembly.instantiate(bytes).then(
    ({ instance }) => instance.exports as unknown as Engine,
  ));
}

interface Path {
  points: Float64Array;
  marks: Uint8Array;
  stretch: number;
  left: number;
  right: number;
}
function horizontalScale(path: Path) {
  return 0.77 / path.stretch;
}
function layout(
  engine: Engine,
  word: string,
  context: number,
  opts: TypingOptions,
): Path | null {
  const source = word.normalize('NFC');
  if (source.length > 64) return null;
  const id = hands.indexOf(opts.hand);
  const buffer = new TextEncoder().encode(source);
  const ptr = engine.input();
  new Uint8Array(engine.memory.buffer, ptr, 512).set(buffer);
  const pen = engine.preset(id);
  const preset = new Float64Array(engine.memory.buffer, pen, 6);
  // Capture before layout can grow the WebAssembly memory.
  const stretch = preset[1];
  engine.set_writer(+opts.left, 0, 0, 0, 0);
  const schedule = [opts.accents, opts.dots, opts.tBars].reduce(
    (bits, mode, index) => bits | ((timings.indexOf(mode) + 1) << (index * 2)),
    0,
  );
  engine.set_marks(schedule);
  const count = engine.layout(buffer.length, id, ...preset, 0.84, 0, 0, 7, capitalModes.indexOf(opts.ornateCapitals), context);
  if (!count) return null;
  const address = engine.points();
  const points = new Float64Array(
    engine.memory.buffer,
    address,
    count * 6,
  ).slice();
  let left = 0, right = 0;
  for (let i = 0; i < points.length; i += 6) {
    left = Math.min(left, points[i]);
    right = Math.max(right, points[i]);
  }
  const marks = new Uint8Array(
    engine.memory.buffer,
    engine.mark_timings(),
    count,
  ).slice();
  return { points, marks, stretch, left, right };
}

// An editor may reserve the exact advance of each painted word using its own
// layout API. Return true when the text nodes or their positions have changed.
export interface WordMetric {
  range: Range;
  tracking: number;
}
export type AlignWords = (metrics: WordMetric[]) => boolean;

export interface TypingLayer {
  configure(options: TypingOptions): void;
  refresh(typed?: boolean): void;
  dispose(): void;
}

/** Live Preview owns both editable lines and non-editable rendered widgets. */
export const livePreviewSelector = [':scope > .cm-line', tableCell, callout].join(',');

const key = 'inkcommons-cursive';
const excluded = [
  'code,pre,button,input,textarea,select,svg,math,mjx-container,.math,.MathJax',
  '.HyperMD-codeblock,.HyperMD-frontmatter,.diagram,.code-cell,[data-raw]',
  '.internal-embed,.inkcommons-live-widget,.ardoisix-syntax',
  '.cm-inline-code,.cm-math,.cm-url,.cm-formatting,.cm-comment,.cm-hashtag',
  '.cm-tag,.tag,.cm-hmd-codeblock,.cm-hmd-frontmatter',
].join(',');
const links = 'a,.cm-link,.cm-hmd-internal-link';
function skip(element: Element, options: TypingOptions, widget?: Element) {
  if (element.closest(excluded)) return true;
  // Only ignore the read-only boundary enclosing a known rendered block.
  // Nested editors, other embeds and controls still belong to the host.
  const boundary = element.closest('[contenteditable=false]');
  if (boundary && !widget) return true;
  if (widget && boundary && !boundary.contains(widget) &&
      !boundary.matches('.table-cell-wrapper,.callout,.callout-title,.callout-content'))
    return true;
  if (widget) {
    const nested = element.closest('.cm-embed-block,.cm-table-widget,.cm-editor,[contenteditable=true]');
    if (nested && !nested.contains(widget)) return true;
  }
  const link = element.closest(links);
  // Only a rendered label is a candidate. Keep the target and delimiters
  // native while the user is editing Markdown. Never replace the link.
  return !!link && (!options.links || !element.closest('a[href],.cm-underline'));
}

// The theme owns heading sizes. Leave room for ascenders and descenders
// when it uses tighter leading than the normal handwriting style.
function inkHeight(style: CSSStyleDeclaration) {
  const size = parseFloat(style.fontSize);
  return Math.min(size, (parseFloat(style.lineHeight) || Infinity) / 1.35);
}

interface Word {
  range: Range;
  rect: DOMRect;
  color: string;
  size: number;
  height: number;
  fit: boolean;
  cell?: { before: boolean; after: boolean };
  path: Path;
  carried?: Set<number>;
  trailing: boolean;
  pending: Set<number>;
  from: number;
  to: number;
}
interface Paint {
  duration: number;
  draw: (elapsed: number) => void;
}

// Reuse the engine's exact stroke order. During an edit, only newly typed
// letters and unfinished marks participate in the playback clock.
function scheduleWord(word: Word) {
  const {
    path: { points: p, marks },
    from,
    to,
    carried,
    pending,
    trailing,
  } = word;
  if (to <= from && !carried?.size) return null;
  let lastBody = 0;
  const groups = new Map<number, number[]>();
  for (let i = 1; i < marks.length; i++) {
    if (!p[i * 6 + 4]) continue;
    const letter = p[i * 6 + 5];
    if (!marks[i]) lastBody = i;
    if ((letter < from || letter >= to) && !(marks[i] && carried?.has(letter)))
      continue;
    const id = marks[i] ? ~letter : letter;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id)!.push(i);
  }
  if (!groups.size) return null;
  const times = new Map<number, [number, number]>();
  let duration = 0;
  for (const [id, indices] of groups) {
    const first = indices[0];
    if (marks[first] > 1 && first > lastBody && trailing) {
      duration = Math.max(duration, 620);
      pending.add(~id);
    }
    const span = id < 0 ? 145 : 260;
    const delta = (i: number) => Math.max(0.01, p[i * 6 + 3] - p[i * 6 - 3]);
    const total = indices.reduce((n, i) => n + delta(i), 0);
    let at = duration;
    for (const i of indices) {
      const next = at + (span * delta(i)) / total;
      times.set(i, [at, next]);
      at = next;
    }
    duration += span;
  }
  return { times, duration };
}

/** The editor owns its DOM and history. Only paint ranges and a sibling layer. */
export function mountCursiveTyping(
  root: HTMLElement,
  selector: string,
  initial: TypingOptions,
  onError?: (error: unknown) => void,
  alignWords?: AlignWords,
): TypingLayer {
  const doc = root.ownerDocument,
    win = doc.defaultView!;
  const host = root.parentElement!;
  const overlay = doc.createElement('div');
  overlay.className = 'inkcommons-typing-layer';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.inert = true;
  const media = win.matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = win.matchMedia('(forced-colors: active)');
  const registry = win.CSS?.highlights;
  let opts = typingOptions(initial),
    engine: Engine | undefined;
  let mounted = false,
    disposed = false,
    composing = false,
    typed = false;
  let frame = 0,
    motion = 0;
  const theme = new win.MutationObserver(() => refresh());
  const cache = new Map<string, Path | null>();
  const delayed = new WeakMap<
    Element,
    { at: number; end: number; letters: Set<number> }
  >();
  let oldText = new WeakMap<Element, string>();
  let owned: Range[] = [];
  const resize = new win.ResizeObserver(() => refresh());
  const changes = new win.MutationObserver(() => refresh());

  const pen = doc.createElement('span');
  pen.className = 'inkcommons-pen';
  pen.hidden = true;
  function placePen(x: number, y: number) {
    pen.style.left = x - 7 + 'px';
    pen.style.top = y - 50 + 'px';
    pen.classList.toggle('is-left', opts.left);
    pen.hidden = false;
  }
  function caret() {
    const selection = doc.getSelection();
    if (
      !opts.pen ||
      !mounted ||
      composing ||
      contrast.matches ||
      doc.activeElement !== root ||
      !selection?.isCollapsed ||
      !selection.rangeCount ||
      !root.contains(selection.focusNode)
    ) {
      pen.hidden = true;
      return;
    }
    const range = selection.getRangeAt(0);
    const node = range.startContainer;
    const element =
      node.nodeType === 1 ? (node as Element) : node.parentElement;
    if (!element || skip(element, opts)) {
      pen.hidden = true;
      return;
    }
    const block = element.closest('.cm-line,p,h1,h2,h3,h4,h5,h6,li,blockquote');
    const type = block && contentType(block);
    if (
      !block ||
      !root.contains(block) ||
      !type ||
      !opts.elements[type]
    ) {
      pen.hidden = true;
      return;
    }
    const rect = range.getBoundingClientRect();
    const box = rect.height ? rect : block.getBoundingClientRect();
    const origin = overlay.getBoundingClientRect(),
      zoom = origin.width || 1;
    placePen(
      (box.left - origin.left) / zoom,
      (box.top - origin.top + box.height / 2) / zoom +
        inkHeight(win.getComputedStyle(element)) * 0.23,
    );
  }
  function clear() {
    pen.hidden = true;
    win.cancelAnimationFrame(motion);
    const highlight = registry?.get(key);
    if (highlight) {
      for (const range of owned) highlight.delete(range);
      if (!highlight.size) registry.delete(key);
    }
    owned = [];
    overlay.replaceChildren();
  }

  function measure(
    line: HTMLElement,
    animate: boolean,
    metrics?: WordMetric[],
    zoom = 1,
  ): Word[] {
    const words: Word[] = [];
    const widget = widgetType(line);
    // Widget ranges have no editable document positions. Keep their native
    // wrapping and never send them to a host's word-spacing callback.
    if (widget && metrics) return words;
    if (widget === 'tables' && editingCell(line)) return words;
    if (widget === 'callouts' && line.parentElement?.closest(callout)) return words;
    const type = widget ?? contentType(line);
    if (!type || !opts.elements[type]) return words;
    const previous = oldText.get(line) ?? '';
    const value = line.textContent ?? '';
    if (!metrics) oldText.set(line, value);
    if (value.length > 4096 || !value.trim()) return words;
    let start = 0,
      end = 0;
    if (
      !widget &&
      animate &&
      value !== previous &&
      line.contains(doc.getSelection()?.focusNode ?? null)
    ) {
      while (start < previous.length && previous[start] === value[start])
        start++;
      let suffix = 0;
      while (
        suffix < Math.min(value.length, previous.length) - start &&
        previous[previous.length - 1 - suffix] ===
          value[value.length - 1 - suffix]
      )
        suffix++;
      end = value.length - suffix;
      if (end - start > 16) end = start;
    }
    const prior = delayed.get(line);
    if (!metrics) delayed.delete(line);
    const walker = doc.createTreeWalker(line, win.NodeFilter.SHOW_TEXT);
    // A word can occur twice with different initials. Advance through the
    // intervening text once, including words painted by the native editor.
    let context = 0, scanned = 0;
    let offset = 0;
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const part = node.nodeValue ?? '',
        base = offset;
      offset += part.length;
      const parent = node.parentElement;
      if (!parent || skip(parent, opts, widget ? line : undefined)) continue;
      const style = win.getComputedStyle(parent);
      const size = parseFloat(style.fontSize);
      if (!(size > 0) || style.visibility !== 'visible') continue;
      // Preserve text boundaries for the editor. Let the engine decide which
      // numbers, punctuation and symbols have strokes. Unsupported runs stay native.
      for (const match of part.matchAll(
        /((?:[a-z][a-z0-9+.-]*:\/\/|mailto:|www\.)[^\s<>]+)|[0-9]+(?:[.,][0-9]+)+|[\p{L}\p{M}0-9]+(?:[’'-][\p{L}\p{M}0-9]+)*|[\p{P}\p{S}]+/giu,
      )) {
        if (match[1]) continue; // Keep literal URLs native, even in rendered links.
        const word = match[0],
          pos = match.index;
        const range = doc.createRange();
        range.setStart(node, pos);
        range.setEnd(node, pos + word.length);
        const boxes = range.getClientRects();
        // Preserve the same advance if a narrow viewport wraps the word.
        // Otherwise removing its spacing can toggle wrapping on every resize.
        if (!boxes.length || (!metrics && boxes.length !== 1)) continue;
        const rect = boxes[0];
        if (
          !rect.width ||
          rect.bottom < 0 ||
          rect.top > win.innerHeight ||
          rect.right < 0 ||
          rect.left > win.innerWidth
        )
          continue;
        for (const ch of value.slice(scanned, base + pos))
          context = engine!.capital_after(context, ch.codePointAt(0)!);
        scanned = base + pos;
        const key = context + word;
        if (!cache.has(key)) {
          if (cache.size >= 256) cache.delete(cache.keys().next().value!);
          cache.set(key, layout(engine!, word, context, opts));
        }
        const path = cache.get(key);
        if (!path) continue;
        if (metrics) {
          // A native word already includes the current tracking. Adjust only
          // the reserved width, keeping both pen scales independent of text length.
          const current = parseFloat(style.letterSpacing) || 0;
          const width = Array.from(boxes).reduce((sum, box) => sum + box.width, 0) / zoom;
          const target = size * (horizontalScale(path) * path.right + 0.045);
          const count = word.normalize('NFC').length;
          const delta = target - width;
          // Native text metrics can round the full range to a CSS pixel.
          const tracking = Math.abs(delta) < 1.05 ? current : current + delta / count;
          metrics.push({ range, tracking: Math.round(tracking * 1000) / 1000 });
          continue;
        }
        const rel = base + pos;
        const normalized = (index: number) =>
          word.slice(0, Math.max(0, index - rel)).normalize('NFC').length;
        const carried =
          prior && prior.at === rel && prior.end === start && end > start
            ? prior.letters
            : undefined;
        const trailing = end === value.length && end === rel + word.length;
        const pending = new Set<number>();
        if (trailing && end > start)
          delayed.set(line, { at: rel, end, letters: pending });
        words.push({
          carried,
          pending,
          trailing,
          range,
          rect,
          color: style.color,
          size,
          height: inkHeight(style),
          fit: !!widget || (type === 'headings' && !alignWords),
          cell: widget === 'tables' ? {
            before: /\s/.test(value[rel - 1] ?? ''),
            after: /\s/.test(value[rel + word.length] ?? ''),
          } : undefined,
          path,
          from: normalized(start),
          to: normalized(end),
        });
      }
    }
    return words;
  }

  function paint(word: Word, origin: DOMRect): Paint | null {
    const { rect, path, color, size, from, to } = word;
    const canvas = doc.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const ratio = Math.min(3, Math.max(1, win.devicePixelRatio));
    // The host can zoom the page independently of the display pixel ratio.
    const zoom = origin.width || 1;
    // Fit rendered words to their native advances. In the editable text
    // keep the pen scale stable as letters are added to the same word.
    const advance = rect.width / zoom;
    let sx: number;
    let offset = 0;
    if (word.cell && path.right > path.left) {
      // A cell cannot reserve extra tracking. Keep the entry stroke and
      // round nib inside the word box, leaving space only at word breaks.
      const inset = Math.min(size * 0.11, advance * 0.15);
      const before = word.cell.before ? inset : 0;
      const after = word.cell.after ? inset : 0;
      sx = (advance - before - after) / (path.right - path.left);
      offset = before - path.left * sx;
    } else {
      sx = word.fit && path.right > 0 ? advance / path.right : size * horizontalScale(path);
    }
    const sy = word.height * 0.79,
      pad = size * 0.32;
    canvas.width = Math.ceil(
      (Math.max(advance, path.right * sx) + pad * 2) * ratio,
    );
    canvas.height = Math.ceil(2.64 * size * ratio);
    const width = canvas.width / ratio,
      height = canvas.height / ratio;
    canvas.style.width = width + 'px';
    canvas.style.height = height + 'px';
    const tx = (rect.left - origin.left) / zoom - pad;
    const ty = (rect.top - origin.top + rect.height / 2) / zoom - height / 2;
    canvas.style.transform = 'translate(' + tx + 'px,' + ty + 'px)';
    ctx.scale(ratio, ratio);
    ctx.strokeStyle = color;
    ctx.lineCap = 'round';
    const p = path.points;
    const baseline = height / 2 + word.height * 0.23;
    const plan = scheduleWord(word);
    const draw = (elapsed: number) => {
      ctx.clearRect(0, 0, width, height);
      let tipX = NaN,
        tipY = NaN;
      for (let j = 6; j < p.length; j += 6) {
        if (!p[j + 4]) continue;
        const movingPoint = plan?.times.get(j / 6);
        if (movingPoint && elapsed < movingPoint[0]) continue;
        const t = movingPoint
          ? Math.min(
              1,
              (elapsed - movingPoint[0]) / (movingPoint[1] - movingPoint[0]),
            )
          : 1;
        const x = pad + offset + p[j - 6] * sx,
          y = baseline + p[j - 5] * sy;
        ctx.lineWidth = Math.max(
          0.85 / ratio,
          sy * (0.012 + (0.078 * (p[j + 2] + p[j - 4])) / 2),
        );
        ctx.beginPath();
        ctx.moveTo(x, y);
        const xx = x + (p[j] - p[j - 6]) * sx * t;
        const yy = y + (p[j + 1] - p[j - 5]) * sy * t;
        ctx.lineTo(xx, yy);
        if (movingPoint) {
          tipX = tx + xx;
          tipY = ty + yy;
        }
        ctx.stroke();
      }
      if (opts.pen && !pen.hidden && Number.isFinite(tipX)) {
        const sel = doc.getSelection();
        if (
          sel?.focusNode === word.range.startContainer &&
          sel.focusOffset === word.range.startOffset + to
        )
          placePen(tipX, tipY);
      }
    };
    draw(0);
    overlay.append(canvas);
    owned.push(word.range);
    return plan ? { draw, duration: plan.duration } : null;
  }

  function redraw() {
    frame = 0;
    if (!mounted || !engine) return;
    const animate = typed && opts.animate && !media.matches;
    typed = false;
    try {
      if (composing || contrast.matches || !root.isConnected) {
        clear();
        return;
      }
      if (alignWords) {
        const metrics: WordMetric[] = [];
        const zoom = overlay.getBoundingClientRect().width || 1;
        for (const line of root.querySelectorAll<HTMLElement>(selector)) {
          const box = line.getBoundingClientRect();
          if (box.bottom >= 0 && box.top <= win.innerHeight && box.height)
            measure(line, false, metrics, zoom);
        }
        if (alignWords(metrics)) {
          // The host just replaced the measured DOM. Paint the fresh ranges
          // in this same frame and do not interrupt the animation next frame.
          changes.takeRecords();
        }
      }
      const lines = root.querySelectorAll<HTMLElement>(selector);
      const words: Word[] = [];
      const origin = overlay.getBoundingClientRect();
      for (const line of lines) {
        const box = line.getBoundingClientRect();
        if (box.bottom < 0 || box.top > win.innerHeight || !box.height)
          continue;
        words.push(...measure(line, animate));
      }
      clear();
      const moving: Paint[] = [];
      for (const word of words) {
        const step = paint(word, origin);
        if (step) moving.push(step);
      }
      const highlight = registry.get(key) ?? new win.Highlight();
      for (const range of owned) highlight.add(range);
      if (owned.length) registry.set(key, highlight);
      if (opts.pen) {
        overlay.append(pen);
        caret();
      }
      if (moving.length) {
        const start = win.performance.now();
        const duration = Math.max(...moving.map((step) => step.duration));
        const tick = (now: number) => {
          const elapsed = Math.max(0, (now - start) * opts.speed);
          for (const step of moving) step.draw(elapsed);
          if (elapsed < duration) motion = win.requestAnimationFrame(tick);
          else {
            for (const word of words) word.pending.clear();
            if (opts.pen) caret();
          }
        };
        motion = win.requestAnimationFrame(tick);
      }
    } catch (error) {
      detach();
      onError?.(error);
    }
  }

  function refresh(input = false) {
    if (!mounted) return;
    typed ||= input;
    if (!frame) frame = win.requestAnimationFrame(redraw);
  }
  const relayout = () => refresh();
  const input = (event: Event) =>
    refresh((event as InputEvent).inputType === 'insertText');
  const compose = () => {
    composing = true;
    clear();
  };
  const commit = () => {
    composing = false;
    refresh(true);
  };
  function detach() {
    mounted = false;
    win.cancelAnimationFrame(frame);
    frame = 0;
    typed = false;
    composing = false;
    clear();
    overlay.remove();
    host.classList.remove(
      'inkcommons-typing-host',
      'inkcommons-typing-position',
    );
    for (const type of Object.keys(elementDefaults))
      host.classList.remove('inkcommons-type-' + type);
    host.classList.remove('inkcommons-type-links');
    cache.clear();
    oldText = new WeakMap();
    resize.disconnect();
    changes.disconnect();
    theme.disconnect();
    root.removeEventListener('input', input);
    root.removeEventListener('compositionstart', compose);
    root.removeEventListener('compositionend', commit);
    doc.removeEventListener('selectionchange', caret);
    root.removeEventListener('focus', caret);
    root.removeEventListener('blur', caret);
    root.removeEventListener('focusin', relayout);
    root.removeEventListener('focusout', relayout);
    win.removeEventListener('scroll', relayout, true);
    win.removeEventListener('resize', relayout);
    contrast.removeEventListener('change', relayout);
    media.removeEventListener('change', relayout);
  }

  function styleBlocks() {
    for (const type of Object.keys(elementDefaults) as ContentType[])
      host.classList.toggle('inkcommons-type-' + type, opts.elements[type]);
    host.classList.toggle('inkcommons-type-links', opts.links);
  }

  function configure(options: TypingOptions) {
    if (disposed) return;
    opts = typingOptions(options);
    if (!opts.enabled) {
      if (mounted) detach();
      return;
    }
    cache.clear();
    if (mounted) {
      styleBlocks();
      refresh();
      return;
    }
    if (!registry || !win.Highlight) {
      onError?.(new Error('CSS highlights unavailable'));
      return;
    }
    loadEngine()
      .then((module) => {
        if (disposed || mounted || !opts.enabled) return;
        engine = module;
        mounted = true;
        if (win.getComputedStyle(host).position === 'static')
          host.classList.add('inkcommons-typing-position');
        host.classList.add('inkcommons-typing-host');
        styleBlocks();
        host.append(overlay);
        root.addEventListener('input', input);
        root.addEventListener('compositionstart', compose);
        root.addEventListener('compositionend', commit);
        doc.addEventListener('selectionchange', caret);
        root.addEventListener('focus', caret);
        root.addEventListener('blur', caret);
        root.addEventListener('focusin', relayout);
        root.addEventListener('focusout', relayout);
        win.addEventListener('scroll', relayout, true);
        win.addEventListener('resize', relayout);
        contrast.addEventListener('change', relayout);
        media.addEventListener('change', relayout);
        resize.observe(root);
        for (const node of [doc.documentElement, doc.body]) {
          theme.observe(node, {
            attributes: true,
            attributeFilter: ['class', 'style', 'data-theme'],
          });
        }
        changes.observe(root, {
          childList: true,
          subtree: true,
          characterData: true,
          attributeFilter: ['class', 'style', 'hidden', 'contenteditable'],
        });
        refresh();
      })
      .catch((error) => {
        if (!disposed && opts.enabled) {
          detach();
          onError?.(error);
        }
      });
  }
  configure(opts);
  return {
    configure,
    refresh,
    dispose() {
      disposed = true;
      if (mounted) detach();
    },
  };
}
