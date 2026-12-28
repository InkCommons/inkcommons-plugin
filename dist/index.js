var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// vendor/recognition-math.mjs
var recognition_math_exports = {};
__export(recognition_math_exports, {
  createMathRecognizer: () => createMathRecognizer
});
function send(api, bytes) {
  if (bytes.byteLength > 2147483647) throw new RangeError("input too large");
  const ptr = api.reserve(bytes.byteLength) >>> 0;
  if (!ptr) throw new RangeError("cannot allocate input");
  let at = 0;
  const dest = new Uint8Array(api.memory.buffer, ptr, bytes.byteLength);
  for (const part of bytes.parts) {
    dest.set(part, at);
    at += part.byteLength;
  }
}
function parts(...list) {
  return { parts: list, byteLength: list.reduce((n, p) => n + p.byteLength, 0) };
}
function receive(api, status) {
  const text = decoder.decode(new Uint8Array(api.memory.buffer, api.output_ptr() >>> 0, api.output_len()));
  if (status) throw new Error(text);
  if (text) return JSON.parse(text);
}
function numbers(values, optional = false) {
  if (optional && values === void 0) return void 0;
  if (!Array.isArray(values) && !(ArrayBuffer.isView(values) && "length" in values)) {
    throw new TypeError("expected an array of samples");
  }
  return Array.from(values, (v) => {
    if (optional && v == null) return null;
    if (!Number.isFinite(v)) throw new TypeError("expected finite samples");
    return v;
  });
}
function flat({ x, y, t, pressure, offsets }) {
  return {
    x: numbers(x),
    y: numbers(y),
    t: numbers(t, true),
    pressure: numbers(pressure, true),
    offsets: numbers(offsets)
  };
}
function flatten(strokes) {
  const out = { x: [], y: [], t: [], pressure: [], offsets: [0] };
  for (const stroke of strokes) {
    for (const p of stroke) {
      out.x.push(p.x);
      out.y.push(p.y);
      out.t.push(p.t);
      out.pressure.push(p.pressure);
    }
    out.offsets.push(out.x.length);
  }
  return out;
}
function settings({ maxCandidates, ruling, prior, systems } = {}) {
  if (maxCandidates !== void 0 && !Number.isInteger(maxCandidates)) {
    throw new TypeError("maxCandidates must be an integer");
  }
  if (prior !== void 0 && typeof prior !== "boolean") throw new TypeError("prior must be a boolean");
  if (systems !== void 0 && typeof systems !== "boolean") throw new TypeError("systems must be a boolean");
  if (ruling !== void 0) {
    const { origin, slope, spacing } = ruling;
    if (![...origin ?? [], slope, spacing].every(Number.isFinite) || origin.length !== 2) {
      throw new TypeError("invalid ruling");
    }
  }
  return { maxCandidates, ruling, prior, systems };
}
async function createMathRecognizer(wasm, {
  pairs,
  pairsAlphabet,
  context,
  contextAlphabet,
  model = { id: "inkcommons-math-stroke-model", version: "local" },
  prior,
  priorWeight
}) {
  const files = [pairs, pairsAlphabet, context, contextAlphabet];
  if (files.some((p) => !(p instanceof Uint8Array) || !p.byteLength)) {
    throw new TypeError("expected nonempty Uint8Array model files");
  }
  if (prior !== void 0 && (!(prior instanceof Uint8Array) || !prior.byteLength)) {
    throw new TypeError("expected a nonempty Uint8Array prior");
  }
  if (prior === void 0 !== (priorWeight === void 0)) {
    throw new TypeError("prior and priorWeight go together");
  }
  if (priorWeight !== void 0 && !Number.isFinite(priorWeight)) {
    throw new TypeError("priorWeight must be a finite number");
  }
  const module = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
  const api = new WebAssembly.Instance(module).exports;
  const id = encoder.encode(JSON.stringify({ id: model.id, version: model.version }));
  send(api, parts(...files, id));
  receive(api, api.load_math(pairs.length, pairsAlphabet.length, context.length, contextAlphabet.length));
  if (prior) {
    send(api, parts(prior));
    receive(api, api.load_math_prior(priorWeight));
  }
  function call(method, ink, options = {}) {
    const { signal } = options;
    signal?.throwIfAborted();
    send(api, parts(encoder.encode(JSON.stringify({ flat: ink, ...settings(options) }))));
    const result = receive(api, method());
    signal?.throwIfAborted();
    return result;
  }
  return {
    /** Read all strokes, in writing order, as one maths region. With
     * `systems: true`, a braced system of equations gives a maths system
     * result instead (`kind: 'math-system'`, ADR 0052). */
    async recognize(strokes, options) {
      return call(api.recognize, flat(flatten(strokes)), options);
    },
    async recognizeFlat(ink, options) {
      return call(api.recognize, flat(ink), options);
    },
    /** Analyse a page and read each maths region found. */
    async recognizePage(strokes, options) {
      return call(api.recognize_page, flat(flatten(strokes)), options);
    },
    async recognizePageFlat(ink, options) {
      return call(api.recognize_page, flat(ink), options);
    },
    /** The loaded LaTeX prior's weight, or null without a prior. */
    get priorWeight() {
      return prior ? priorWeight : null;
    },
    get memoryBytes() {
      return api.memory.buffer.byteLength;
    }
  };
}
var encoder, decoder;
var init_recognition_math = __esm({
  "vendor/recognition-math.mjs"() {
    "use strict";
    encoder = new TextEncoder();
    decoder = new TextDecoder("utf-8", { fatal: true });
  }
});

// src/plugin.ts
import { emptyDrawing, toInkml, drawingFormat as drawingFormat2, editDrawing, editDrawingResult, flattenInkTiming } from "@inkcommons/core/editor/host";
import { checkMathResult, FormulaHandoffs, MATH_VOCABULARIES, readMathAnnotation, readRecognitionInk, supportsMathVocabulary, updateMathRegions as updateMathRegions2 } from "@inkcommons/core";

// src/formula/model.ts
var hub = "https://huggingface.co/InkCommons/inkcommons-recognition-preview/resolve/56804514768d5feb3caf48ef6794565599086eb6/math/";
var file = (name, path, sha2562, bytes, base = hub) => Object.freeze({ name, path, url: base + path, sha256: sha2562, bytes });
var MATH_PREVIEW_M8_17B = Object.freeze({
  id: "m8.17b-math-preview",
  experimental: true,
  model: Object.freeze({ id: "inkcommons-math-stroke-model", version: "m8.17b-2026-12-26" }),
  vocabulary: "inkcommons-math/1",
  card: "https://github.com/InkCommons/inkcommons-recognition/blob/main/docs/models/m8.17b-math-preview.md",
  module: file("module", "math.wasm", "f46a91cb44a42608f98d8694cf03108147d6ab27faf5c9eb95bb9a668124875b", 776082, "https://inkcommons.github.io/recognition/demo/"),
  pairs: file("pairs", "pairs.safetensors", "31b73ab5d33b2b3c1d23a02c3bd396bc56e9f58e28411df89945ec5f701ce257", 348888),
  pairsAlphabet: file("pairsAlphabet", "pairs.alphabet.txt", "548ed5d1cd284e9f3a1cc9ce0e83b2026a62e307a8e77ea069587d5cc4af6fa1", 83),
  context: file("context", "context.safetensors", "7ee3564db9e4b963fd14c2f403efb5c487a3498e1a11d2d389405f716bfcb004", 500864),
  contextAlphabet: file("contextAlphabet", "context.alphabet.txt", "446ad6989706cd0ecbbc0d47a9ec737f2c126b1a075790f787d323490e905dd2", 385),
  prior: Object.freeze({ artifact: file("prior", "latex-prior.tsv", "8ef33c4a25c53f2e814130323d3a52198dbd597af9a6c2fca18e134bbcac4dd6", 88565), weight: 0.25 })
});
function formulaArtifacts(model, prior = true) {
  const files = [model.module, model.pairs, model.pairsAlphabet, model.context, model.contextAlphabet];
  return prior && model.prior ? [...files, model.prior.artifact] : files;
}

// src/formula/loader.ts
var defaultRuntime = async (module, files) => {
  const { createMathRecognizer: createMathRecognizer2 } = await Promise.resolve().then(() => (init_recognition_math(), recognition_math_exports));
  return createMathRecognizer2(module, files);
};
async function sha256(bytes) {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error("SHA-256 is not available in this window.");
  const digest = new Uint8Array(await subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}
var message = (error) => error instanceof Error ? error.message : String(error);
async function loadFormulaReader(read, model, options) {
  const { signal } = options;
  const usePrior = options.prior ?? true;
  const bytes = /* @__PURE__ */ new Map();
  for (const artifact of formulaArtifacts(model, usePrior)) {
    if (signal.aborted) return { status: "cancelled" };
    let data;
    try {
      data = await read(artifact, { signal });
    } catch (error) {
      return signal.aborted ? { status: "cancelled" } : { status: "unavailable", reason: "missing", artifact: artifact.path, message: message(error) };
    }
    if (signal.aborted) return { status: "cancelled" };
    if (data === null || data === void 0) return { status: "unavailable", reason: "missing", artifact: artifact.path };
    const view = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : Object.prototype.toString.call(data) === "[object ArrayBuffer]" ? new Uint8Array(data) : null;
    if (!view) return { status: "unavailable", reason: "missing", artifact: artifact.path, message: "Expected bytes." };
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    let digest;
    try {
      digest = await sha256(copy);
    } catch (error) {
      return { status: "unavailable", reason: "digest", artifact: artifact.path, message: message(error) };
    }
    if (copy.byteLength !== artifact.bytes || digest !== artifact.sha256) {
      return { status: "unavailable", reason: "digest", artifact: artifact.path, message: `${artifact.path} does not match its pinned SHA-256 digest.` };
    }
    bytes.set(artifact.name, copy);
  }
  if (signal.aborted) return { status: "cancelled" };
  try {
    const reader = await (options.runtime ?? defaultRuntime)(bytes.get("module"), {
      pairs: bytes.get("pairs"),
      pairsAlphabet: bytes.get("pairsAlphabet"),
      context: bytes.get("context"),
      contextAlphabet: bytes.get("contextAlphabet"),
      model: { id: model.model.id, version: model.model.version },
      ...usePrior && model.prior ? { prior: bytes.get("prior"), priorWeight: model.prior.weight } : {}
    });
    return signal.aborted ? { status: "cancelled" } : { status: "ready", reader };
  } catch (error) {
    return signal.aborted ? { status: "cancelled" } : { status: "unavailable", reason: "module", message: message(error) };
  }
}

// src/formula/session.ts
import { mathVocabularyLabels, updateMathRegions } from "@inkcommons/core";

// src/formula/latex.ts
var MAX_DEPTH = 32;
var LIMITS = /* @__PURE__ */ new Set(["\\sum", "\\prod", "\\lim"]);
var INTEGRALS = /* @__PURE__ */ new Set(["\\int", "\\iint"]);
var DECORATED_BY = { "\\overrightarrow": "Below", "\\overleftarrow": "Below", "\\overline": "Below", "\\underline": "Above" };
var Invalid = class extends Error {
};
function canonicalLatex(labels, relations) {
  try {
    return write(tree(labels, relations));
  } catch (error) {
    if (error instanceof Invalid) return null;
    throw error;
  }
}
function tree(labels, relations) {
  const n = labels.length;
  if (!n) throw new Invalid();
  const children = labels.map(() => ({}));
  const parent = new Array(n).fill(false);
  for (const { parent: p, child: c, relation } of relations) {
    if (p < 0 || c < 0 || p >= n || c >= n || p === c || parent[c] || children[p][relation] !== void 0) throw new Invalid();
    parent[c] = true;
    children[p][relation] = c;
  }
  const roots = parent.flatMap((has, i) => has ? [] : [i]);
  if (roots.length !== 1) throw new Invalid();
  const seen = /* @__PURE__ */ new Set();
  const row = (start, depth) => {
    if (depth > MAX_DEPTH) throw new Invalid();
    const nodes = [];
    for (let current = start; current !== void 0; current = children[current].Right) {
      if (seen.has(current)) throw new Invalid();
      seen.add(current);
      nodes.push(node(current, depth));
    }
    return nodes;
  };
  const node = (symbol, depth) => {
    const c = children[symbol], label = labels[symbol];
    const sub = (slot) => slot === void 0 ? void 0 : row(slot, depth + 1);
    if (label === "-" && (c.Above !== void 0 || c.Below !== void 0)) {
      if (c.Above === void 0 || c.Below === void 0 || c.Sup !== void 0 || c.Sub !== void 0 || c.Inside !== void 0) throw new Invalid();
      return { kind: "fraction", numerator: row(c.Above, depth + 1), denominator: row(c.Below, depth + 1) };
    }
    if (label === "\\sqrt") {
      if (c.Below !== void 0 || c.Inside === void 0) throw new Invalid();
      return { kind: "root", index: sub(c.Above), radicand: row(c.Inside, depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    const body = DECORATED_BY[label];
    if (body) {
      for (const slot of ["Above", "Below", "Inside"]) if (slot !== body && c[slot] !== void 0) throw new Invalid();
      if (c[body] === void 0) throw new Invalid();
      return { kind: "decorated", decoration: label, body: row(c[body], depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    if (c.Inside !== void 0) throw new Invalid();
    if (!LIMITS.has(label) && !INTEGRALS.has(label) && (c.Above !== void 0 || c.Below !== void 0)) throw new Invalid();
    if (c.Sub !== void 0 && c.Below !== void 0 || c.Sup !== void 0 && c.Above !== void 0) throw new Invalid();
    return { kind: "symbol", label, scripts: { sub: sub(c.Sub ?? c.Below), sup: sub(c.Sup ?? c.Above) } };
  };
  const result = row(roots[0], 0);
  if (seen.size !== n) throw new Invalid();
  return result;
}
function count(row) {
  const scripts = (s) => (s.sub ? count(s.sub) : 0) + (s.sup ? count(s.sup) : 0);
  return row.reduce((total, node) => total + 1 + (node.kind === "symbol" ? scripts(node.scripts) : node.kind === "fraction" ? count(node.numerator) + count(node.denominator) : node.kind === "root" ? (node.index ? count(node.index) : 0) + count(node.radicand) + scripts(node.scripts) : count(node.body) + scripts(node.scripts)), 0);
}
function write(row) {
  const out = [];
  const group = (r) => {
    out.push("{");
    rowTokens(r);
    out.push("}");
  };
  const scripts = (s) => {
    if (s.sub) {
      out.push("_");
      group(s.sub);
    }
    if (s.sup) {
      out.push("^");
      group(s.sup);
    }
  };
  const rowTokens = (r) => {
    for (const node of r) {
      if (node.kind === "symbol") {
        out.push(node.label);
        scripts(node.scripts);
      } else if (node.kind === "fraction") {
        out.push("\\frac");
        group(node.numerator);
        group(node.denominator);
      } else if (node.kind === "root") {
        out.push("\\sqrt");
        if (node.index) {
          out.push("[");
          for (const part of node.index) {
            const bracket = part.kind === "symbol" && part.label === "]";
            if (bracket) out.push("{");
            rowTokens([part]);
            if (bracket) out.push("}");
          }
          out.push("]");
        }
        group(node.radicand);
        scripts(node.scripts);
      } else {
        out.push(node.decoration === "\\overrightarrow" && count(node.body) === 1 ? "\\vec" : node.decoration);
        group(node.body);
        scripts(node.scripts);
      }
    }
  };
  rowTokens(row);
  return out.join(" ");
}

// src/formula/preview.ts
var svgNs = "http://www.w3.org/2000/svg";
function mountFormulaPreview(session, host, ink, container, options = {}) {
  const doc = container.ownerDocument;
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener("abort", abort, { once: true });
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== void 0) node.textContent = text;
    return node;
  };
  const root = el("div", "inkcommons-formula");
  container.append(root);
  const svg = doc.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "inkcommons-formula-ink");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Handwritten formula");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const trace of session.strokes) for (const p of ink[trace] ?? []) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const size = Math.max(maxX - minX, maxY - minY, 1), pad = size * 0.08 + 2;
  if (Number.isFinite(minX)) svg.setAttribute("viewBox", `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  const width = String(size / 60 + 1);
  const line = (trace, start, end, className) => {
    const points = (ink[trace] ?? []).slice(start, end);
    if (!points.length) return null;
    const path = doc.createElementNS(svgNs, "polyline");
    path.setAttribute("class", className);
    path.setAttribute("data-trace", String(trace));
    path.setAttribute("points", (points.length === 1 ? [points[0], points[0]] : points).map((p) => `${p.x},${p.y}`).join(" "));
    path.setAttribute("fill", "none");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-width", width);
    return path;
  };
  for (const trace of session.strokes) {
    const path = line(trace, 0, Infinity, "inkcommons-formula-stroke");
    if (path) svg.append(path);
  }
  const overlay = doc.createElementNS(svgNs, "g");
  svg.append(overlay);
  root.append(svg);
  const rendering = el("div", "inkcommons-formula-rendering");
  rendering.setAttribute("aria-live", "polite");
  const candidates = el("div", "inkcommons-formula-candidates");
  const symbols = el("div", "inkcommons-formula-symbols");
  symbols.setAttribute("role", "group");
  symbols.setAttribute("aria-label", "Symbols");
  const alternatives = el("div", "inkcommons-formula-alternatives");
  alternatives.setAttribute("role", "group");
  alternatives.setAttribute("aria-label", "Alternatives");
  const actions = el("div", "inkcommons-formula-actions");
  const status = el("p", "inkcommons-formula-status");
  status.setAttribute("role", "status");
  root.append(rendering, candidates, symbols, alternatives, actions, status);
  let focused = null;
  let renderToken = 0;
  let firstRender;
  const ready = new Promise((resolve) => {
    firstRender = resolve;
  });
  const highlight = (ranges, className) => {
    for (const r of ranges) {
      const path = line(r.trace, r.start, r.end, className);
      if (path) overlay.append(path);
    }
  };
  const button = (label, title, onClick) => {
    const b = el("button", "inkcommons-action", label);
    b.type = "button";
    b.title = title;
    b.setAttribute("aria-label", title);
    b.addEventListener("click", onClick);
    return b;
  };
  const fallback = (latex) => {
    const code = el("code", "inkcommons-formula-latex", latex);
    rendering.replaceChildren(code);
  };
  const render2 = async () => {
    const token = ++renderToken;
    const reading = session.reading();
    let used = "latex";
    const renderer = host.formula?.renderFormula;
    if (!renderer) fallback(reading.latex);
    else {
      try {
        const out = await renderer({ latex: reading.latex, ...reading.mathml ? { mathml: reading.mathml } : {}, document: doc }, { signal: controller.signal });
        if (token !== renderToken || controller.signal.aborted) return;
        if (out.status === "rendered") {
          rendering.replaceChildren(out.element);
          used = "host";
        } else fallback(reading.latex);
      } catch {
        if (token !== renderToken || controller.signal.aborted) return;
        fallback(reading.latex);
      }
    }
    firstRender({ status: "ready", rendered: used });
  };
  const draw = () => {
    if (controller.signal.aborted) return;
    const reading = session.reading();
    overlay.replaceChildren();
    highlight(reading.unassigned, "inkcommons-formula-unassigned");
    if (focused !== null && reading.symbols[focused]) highlight(reading.symbols[focused].ink, "inkcommons-formula-highlight");
    candidates.replaceChildren();
    if (reading.candidates > 1) {
      const select = el("select");
      select.setAttribute("aria-label", "Reading");
      for (let i = 0; i < reading.candidates; i++) {
        const option = el("option", void 0, `${i + 1}. ${session.result.candidates[i].latex}`);
        option.value = String(i);
        option.selected = i === reading.candidate;
        select.append(option);
      }
      select.addEventListener("change", () => {
        focused = null;
        session.select(Number(select.value));
      });
      candidates.append(select);
    }
    symbols.replaceChildren(...reading.symbols.map((symbol) => {
      const b = button(symbol.label, `Symbol ${symbol.index + 1}: ${symbol.label}${symbol.corrected ? ` (read as ${symbol.original})` : ""}`, () => {
        focused = focused === symbol.index ? null : symbol.index;
        draw();
      });
      b.setAttribute("aria-pressed", String(focused === symbol.index));
      if (symbol.corrected) b.classList.add("is-corrected");
      return b;
    }));
    alternatives.replaceChildren();
    if (focused !== null && reading.symbols[focused]) {
      const symbol = reading.symbols[focused];
      const labels = [...symbol.corrected ? [symbol.original] : [], ...symbol.alternatives.map((a) => a.label).filter((l) => l !== symbol.label)];
      for (const label of labels) {
        alternatives.append(button(label, `Replace ${symbol.label} with ${label}`, () => {
          const change = session.correct(symbol.index, label);
          status.textContent = change.status === "changed" ? "" : change.reason === "layout" ? "This symbol does not fit the layout." : "This reading cannot be corrected.";
        }));
      }
      if (!labels.length) alternatives.append(el("span", void 0, "No alternative."));
    }
    actions.replaceChildren();
    actions.append(button("\u21B6", "Undo correction", () => {
      session.undo();
    }));
    actions.lastChild.disabled = session.closed;
    if (host.formula?.editFormula && host.formula.insertFormulaConditionally) {
      const edit = button("\u270E", "Edit equation", () => {
        edit.disabled = true;
        void session.edit({ signal: controller.signal }).then((result) => {
          status.textContent = result.status === "inserted" ? "Equation inserted." : result.status === "cancelled" ? "" : result.status === "unknown" ? "The equation may have been inserted. Check the note." : "Nothing was inserted.";
          try {
            host.formula?.reportResult?.(result);
          } catch {
          }
          try {
            options.onResult?.(result);
          } catch {
          }
          if (!controller.signal.aborted) draw();
        });
      });
      edit.disabled = session.closed;
      actions.append(edit);
    }
    if (session.closed && !status.textContent) status.textContent = "This reading is no longer current.";
  };
  const unsubscribe = session.subscribe(() => {
    draw();
    void render2();
  });
  const release = () => {
    unsubscribe();
    options.signal?.removeEventListener("abort", abort);
    root.remove();
    firstRender({ status: "cancelled", rendered: "latex" });
  };
  controller.signal.addEventListener("abort", release, { once: true });
  if (controller.signal.aborted) release();
  else {
    draw();
    void render2();
  }
  return { ready, dispose: abort };
}

// src/formula/session.ts
var textError = (error) => error instanceof Error ? error.message : String(error);
function createFormulaSession(deps) {
  const { result, strokes, handoffs } = deps;
  const labels = mathVocabularyLabels(result.vocabulary) ?? [];
  const listeners = /* @__PURE__ */ new Set();
  const history = [];
  let state = { candidate: 0, corrections: /* @__PURE__ */ new Map() };
  let closed = false;
  let open = null;
  let busy = false;
  const notify = () => {
    for (const listener of [...listeners]) {
      try {
        listener();
      } catch {
      }
    }
  };
  const cancelOpen = () => {
    if (open) {
      handoffs.cancel(open);
      open = null;
    }
  };
  const close = () => {
    if (closed) return;
    closed = true;
    cancelOpen();
    deps.signal.removeEventListener("abort", close);
    deps.onClose();
    notify();
    listeners.clear();
  };
  if (deps.signal.aborted) closed = true;
  else deps.signal.addEventListener("abort", close, { once: true });
  const rebuilds = (index) => {
    const candidate = result.candidates[index];
    return canonicalLatex(candidate.symbols.map((x) => x.label), candidate.relations) === candidate.latex;
  };
  const latexOf = (s) => {
    const candidate = result.candidates[s.candidate];
    if (!s.corrections.size) return candidate.latex;
    if (!rebuilds(s.candidate)) return null;
    return canonicalLatex(candidate.symbols.map((x, i) => s.corrections.get(i) ?? x.label), candidate.relations);
  };
  const ink = (ranges) => Object.freeze(ranges.map((r) => Object.freeze({ trace: strokes[r.stroke], start: r.start, end: r.end })));
  const reading = () => {
    const candidate = result.candidates[state.candidate];
    const corrected = state.corrections.size > 0;
    return Object.freeze({
      candidate: state.candidate,
      candidates: result.candidates.length,
      latex: latexOf(state),
      corrected,
      ...corrected ? {} : { mathml: candidate.mathml },
      symbols: Object.freeze(candidate.symbols.map((symbol, index) => Object.freeze({
        index,
        label: state.corrections.get(index) ?? symbol.label,
        original: symbol.label,
        score: symbol.score,
        alternatives: symbol.alternatives,
        ink: ink(symbol.ink),
        corrected: state.corrections.has(index)
      }))),
      unassigned: ink(candidate.unassigned)
    });
  };
  const apply = (next) => {
    if (closed) return { status: "invalid", reason: "closed" };
    if (next.corrections.size && !rebuilds(next.candidate)) return { status: "invalid", reason: "unavailable" };
    if (latexOf(next) === null) return { status: "invalid", reason: "layout" };
    cancelOpen();
    history.push(state);
    state = next;
    notify();
    return { status: "changed", reading: reading() };
  };
  const current = async (call) => {
    const invalid = await deps.validate(call);
    if (invalid) return invalid;
    const input = await deps.read(call);
    if (input.status !== "read") return input;
    if (input.content !== deps.source) deps.changed();
    let source = input.content;
    if (deps.origin === "recognized") {
      try {
        source = updateMathRegions(input.content, [{ strokes, result }]);
      } catch {
      }
    }
    return { status: "current", attachment: input.attachment, document: { document: deps.document(input.attachment), revision: deps.revision(), source } };
  };
  const revision = deps.revision();
  const edit = async (options = {}) => {
    const formula = deps.host.formula;
    if (!formula?.editFormula || !formula.insertFormulaConditionally) return { status: "unsupported" };
    if (closed) return { status: "stale", reason: "cancelled" };
    if (busy) return { status: "conflict", message: "The equation editor is already open for this formula." };
    busy = true;
    const lease = deps.acquire(options.signal);
    const stop = () => lease.signal.aborted || closed;
    const ended = (result2) => {
      if (result2.status !== "cancelled" || closed) close();
      return result2;
    };
    try {
      if (stop()) return { status: "cancelled" };
      const before = await current(lease);
      if (stop()) return { status: "cancelled" };
      if (before.status !== "current") return ended(before);
      if (before.document.revision !== revision) return ended({ status: "stale", reason: "revision" });
      const s = state, latex = latexOf(s);
      let handoff;
      try {
        handoff = handoffs.open(before.document, {
          strokes,
          candidate: s.candidate,
          corrections: [...s.corrections].map(([symbol, label]) => ({ symbol, label })),
          ...s.corrections.size ? { latex } : {}
        });
      } catch {
        return ended({ status: "stale", reason: "region" });
      }
      open = handoff.id;
      let answer;
      try {
        answer = await formula.editFormula(deps.context, handoff, lease);
      } catch (error) {
        if (open === handoff.id) cancelOpen();
        return stop() ? ended({ status: "cancelled" }) : { status: "failed", message: textError(error) };
      }
      if (open !== handoff.id) return ended({ status: "stale", reason: closed ? "cancelled" : "superseded" });
      if (answer.status !== "confirmed" || stop()) {
        cancelOpen();
        return { status: "cancelled" };
      }
      const after = await current(lease);
      if (open !== handoff.id) return ended({ status: "stale", reason: closed ? "cancelled" : "superseded" });
      open = null;
      if (after.status !== "current") {
        handoffs.cancel(handoff.id);
        return ended(after.status === "stale" ? after : after.status === "cancelled" ? { status: "stale", reason: "cancelled" } : after);
      }
      if (stop()) {
        handoffs.cancel(handoff.id);
        return ended({ status: "stale", reason: "cancelled" });
      }
      const done = handoffs.complete(handoff.id, answer.latex, after.document, formula.sameLayout ? { sameLayout: (a, b) => formula.sameLayout(a, b) } : {});
      if (done.status === "rejected") return ended({ status: "stale", reason: done.reason });
      try {
        const inserted = await formula.insertFormulaConditionally(deps.context, { occurrenceToken: deps.occurrence, attachment: deps.attachment, formula: done.formula }, lease);
        if (inserted.status === "inserted") return ended({ status: "inserted", formula: done.formula });
        if (inserted.status === "unknown") return ended({ status: "unknown", operation: "insert-formula", formula: done.formula, path: inserted.path, message: inserted.message });
        return ended(inserted.status === "cancelled" ? { status: "stale", reason: "cancelled" } : inserted);
      } catch (error) {
        return ended({ status: "unknown", operation: "insert-formula", formula: done.formula, message: textError(error) });
      }
    } finally {
      busy = false;
      lease.done();
    }
  };
  const session = {
    strokes,
    result,
    origin: deps.origin,
    get closed() {
      return closed;
    },
    reading,
    select(candidate) {
      if (!Number.isInteger(candidate) || !result.candidates[candidate]) return { status: "invalid", reason: "label" };
      return apply({ candidate, corrections: /* @__PURE__ */ new Map() });
    },
    correct(symbol, label) {
      const candidate = result.candidates[state.candidate];
      if (!Number.isInteger(symbol) || !candidate.symbols[symbol] || !labels.includes(label)) return { status: "invalid", reason: "label" };
      const corrections = new Map(state.corrections);
      if (candidate.symbols[symbol].label === label) corrections.delete(symbol);
      else corrections.set(symbol, label);
      return apply({ candidate: state.candidate, corrections });
    },
    undo() {
      if (closed || !history.length) return null;
      cancelOpen();
      state = history.pop();
      notify();
      return { status: "changed", reading: reading() };
    },
    edit,
    mount(container, options = {}) {
      return mountFormulaPreview(session, deps.host, deps.ink, container, options);
    },
    close,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
  };
  return session;
}

// src/safe-svg.ts
function requireSafeSvg(svg) {
  if (svg.length > 4e6 || /<!DOCTYPE/i.test(svg)) throw new Error("Unsupported or oversized SVG.");
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.querySelector("parsererror") || doc.documentElement.localName !== "svg") throw new Error("Invalid SVG.");
  for (const el of [doc.documentElement, ...doc.documentElement.querySelectorAll("*")]) {
    if (["script", "foreignobject", "style", "animate", "animatemotion", "animatetransform", "set", "discard", "iframe", "object", "embed", "audio", "video"].includes(el.localName.toLowerCase())) throw new Error("Active SVG content is not supported.");
    for (const attr of Array.from(el.attributes)) {
      const name = attr.localName.toLowerCase(), value = attr.value.trim();
      if (name.startsWith("on") || /javascript:|@import|expression\s*\(/i.test(value)) throw new Error("Active SVG content is not supported.");
      if ((name === "href" || name === "src") && !/^#[\w.-]+$/.test(value) && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) throw new Error("External SVG resources are not supported.");
      const remaining = value.replace(/url\(\s*['"]?#[\w.-]+['"]?\s*\)/gi, "");
      if (/url\s*\(|\\/i.test(remaining)) throw new Error("External SVG resources are not supported.");
    }
  }
}

// src/preview.ts
import { fromInkml } from "@inkcommons/core";
import { drawingFormat, drawingSvg, drawingStatus } from "@inkcommons/core/editor/host";

// src/replay.ts
function makeTimeline(drawing) {
  const shapes = drawing.shapes;
  const usable = shapes.every((s) => s.points.length > 0 && s.time?.length === s.points.length && s.time.every((t, i, a) => Number.isFinite(t) && t >= 0 && (i === 0 || t >= a[i - 1])));
  if (!usable) {
    let end2 = 0;
    const strokes2 = shapes.map((s, i) => {
      const start = i ? end2 + 120 : 0;
      const times = s.points.map((_, n) => start + n * 20);
      end2 = times.at(-1) ?? start;
      return { times };
    });
    return { mode: "approximate", duration: end2, strokes: strokes2 };
  }
  let end = 0;
  let lastSession;
  let sessionBase = 0;
  let initialOffset = 0;
  let shared = true;
  const strokes = shapes.map((s, index) => {
    const session = s.timeSession;
    const offset = s.timeOffset;
    const hasClock = session !== void 0 && Number.isFinite(offset) && offset >= 0;
    if (!hasClock || session !== lastSession) {
      if (index > 0) shared = false;
      sessionBase = end;
      initialOffset = hasClock ? offset : 0;
    }
    if (!hasClock) shared = false;
    const start = hasClock ? sessionBase + offset - initialOffset : end;
    const first = s.time[0] ?? 0;
    const times = s.time.map((t) => Math.max(0, start + t - first));
    end = Math.max(end, times.at(-1) ?? end);
    lastSession = hasClock ? session : void 0;
    return { times };
  });
  return { mode: shared ? "recorded" : "stroke-local", duration: end, strokes };
}
function visibleDrawing(drawing, timeline, position) {
  const shapes = [];
  drawing.shapes.forEach((s, i) => {
    const times = timeline.strokes[i]?.times ?? [];
    if (!times.length || position < times[0]) return;
    let count2 = 0;
    while (count2 < times.length && times[count2] <= position) count2++;
    const points = s.points.slice(0, count2);
    const pressure = s.pressure?.length === s.points.length ? s.pressure.slice(0, count2) : void 0;
    if (count2 < times.length && count2 > 0) {
      const a = s.points[count2 - 1], b = s.points[count2];
      const fraction = (position - times[count2 - 1]) / (times[count2] - times[count2 - 1]);
      points.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
      if (pressure && s.pressure) pressure.push(s.pressure[count2 - 1] + (s.pressure[count2] - s.pressure[count2 - 1]) * fraction);
    }
    if (points.length) shapes.push({ ...s, points, ...pressure ? { pressure } : {} });
  });
  return { ...drawing, shapes };
}

// src/replay-controls.ts
var ReplayControls = class {
  constructor(host, drawing, render2, icon = (el, name) => {
    el.textContent = { play: "\u25B6", pause: "\u275A\u275A", "rotate-ccw": "\u21BA" }[name] ?? "";
  }) {
    this.host = host;
    this.render = render2;
    this.icon = icon;
    this.drawing = drawing;
    this.timeline = makeTimeline(drawing);
    this.position = this.timeline.duration;
    host.classList.add("inkcommons-replay");
    const doc = host.ownerDocument;
    this.play = doc.createElement("button");
    this.play.className = "clickable-icon inkcommons-icon-button";
    this.playIcon = doc.createElement("span");
    this.play.append(this.playIcon);
    this.setPlayLabel("Play");
    this.icon(this.playIcon, "play");
    this.reset = doc.createElement("button");
    this.reset.className = "clickable-icon inkcommons-icon-button";
    this.reset.setAttribute("aria-label", "Reset");
    this.reset.title = "Reset";
    const resetIcon = doc.createElement("span");
    this.icon(resetIcon, "rotate-ccw");
    this.reset.append(resetIcon);
    this.slider = doc.createElement("input");
    this.slider.type = "range";
    this.slider.min = "0";
    this.slider.step = "1";
    this.slider.setAttribute("aria-label", "Replay position");
    this.label = doc.createElement("span");
    this.label.className = "inkcommons-replay-time";
    host.append(this.play, this.reset, this.slider, this.label);
    this.play.addEventListener("click", this.toggle);
    this.reset.addEventListener("click", this.rewind);
    this.slider.addEventListener("input", this.seek);
    this.refresh();
  }
  host;
  render;
  icon;
  drawing;
  timeline;
  position;
  frame = null;
  lastTick = null;
  play;
  reset;
  slider;
  label;
  playIcon;
  toggle = () => {
    if (this.frame !== null) {
      this.pause();
      return;
    }
    if (this.position >= this.timeline.duration) this.position = 0;
    this.lastTick = null;
    this.setPlayLabel("Pause");
    this.icon(this.playIcon, "pause");
    this.frame = (this.host.ownerDocument.defaultView ?? window).requestAnimationFrame(this.tick);
    this.refresh();
  };
  tick = (now) => {
    if (this.lastTick !== null) this.position = Math.min(this.timeline.duration, this.position + Math.max(0, now - this.lastTick));
    this.lastTick = now;
    this.refresh();
    if (this.position >= this.timeline.duration) {
      this.pause();
      return;
    }
    this.frame = (this.host.ownerDocument.defaultView ?? window).requestAnimationFrame(this.tick);
  };
  pause() {
    if (this.frame !== null) (this.host.ownerDocument.defaultView ?? window).cancelAnimationFrame(this.frame);
    this.frame = null;
    this.lastTick = null;
    this.setPlayLabel("Play");
    this.icon(this.playIcon, "play");
  }
  setPlayLabel(label) {
    this.play.setAttribute("aria-label", label);
    this.play.title = label;
  }
  rewind = () => {
    this.pause();
    this.position = 0;
    this.refresh();
  };
  seek = () => {
    this.pause();
    this.position = Number(this.slider.value);
    this.refresh();
  };
  refresh() {
    this.slider.max = String(Math.ceil(this.timeline.duration));
    this.slider.value = String(Math.round(this.position));
    this.slider.disabled = this.timeline.duration === 0;
    this.label.textContent = `${(this.position / 1e3).toFixed(1)} / ${(this.timeline.duration / 1e3).toFixed(1)} s`;
    this.label.title = this.timeline.mode === "recorded" ? "Recorded timing" : this.timeline.mode === "stroke-local" ? "Stroke timing" : "Approximate timing";
    this.label.setAttribute("aria-label", `${this.label.textContent}, ${this.label.title}`);
    this.render(this.position >= this.timeline.duration ? this.drawing : visibleDrawing(this.drawing, this.timeline, this.position));
  }
  update(drawing) {
    this.pause();
    this.drawing = drawing;
    this.timeline = makeTimeline(drawing);
    this.position = this.timeline.duration;
    this.refresh();
  }
  destroy() {
    this.pause();
    this.play.removeEventListener("click", this.toggle);
    this.reset.removeEventListener("click", this.rewind);
    this.slider.removeEventListener("input", this.seek);
    this.host.replaceChildren();
  }
};

// src/surface.ts
import { pictureSvg } from "@inkcommons/core/editor/host";
var svgNs2 = "http://www.w3.org/2000/svg";
function previewBounds(drawing, options = {}) {
  const original = { x: drawing.originX ?? 0, y: drawing.originY ?? 0, width: drawing.width, height: drawing.height };
  if (!options.crop) return original;
  const padding = Number.isFinite(options.padding) ? Math.max(0, options.padding) : 20;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const shape of drawing.shapes) {
    const width2 = Number.isFinite(shape.width) ? Math.max(0, shape.width) : 2.5;
    const hasPressure = shape.pressure?.length === shape.points.length;
    let maxPressure = hasPressure ? 0 : 0.5;
    if (hasPressure) for (const pressure of shape.pressure) maxPressure = Math.max(maxPressure, Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0.5);
    const radius = hasPressure ? Math.max(width2 / 2, width2 / 2 * (0.2 + 1.6 * maxPressure)) : width2 / 2;
    shape.points.forEach(([x, y]) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x - radius);
      minY = Math.min(minY, y - radius);
      maxX = Math.max(maxX, x + radius);
      maxY = Math.max(maxY, y + radius);
    });
  }
  if (!Number.isFinite(minX)) return original;
  const width = Math.max(32, maxX - minX + padding * 2), height = Math.max(32, maxY - minY + padding * 2);
  return { x: (minX + maxX - width) / 2, y: (minY + maxY - height) / 2, width, height };
}
function surface(drawing, options = {}, owner = document) {
  const svg = owner.createElementNS(svgNs2, "svg");
  const bounds = previewBounds(drawing, options);
  svg.setAttribute("viewBox", `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
  svg.setAttribute("width", String(bounds.width));
  svg.setAttribute("height", String(bounds.height));
  svg.setAttribute("preserveAspectRatio", "xMinYMin meet");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "Handwritten sketch");
  return svg;
}
function render(svg, drawing) {
  svg.replaceChildren();
  const owner = svg.ownerDocument;
  const Parser = owner.defaultView?.DOMParser ?? DOMParser;
  const picture = new Parser().parseFromString(pictureSvg(drawing), "image/svg+xml");
  for (const child of Array.from(picture.documentElement.children)) svg.appendChild(owner.importNode(child, true));
  for (const stroke of drawing.shapes.filter((s) => s.points.length === 1)) {
    const circle = owner.createElementNS(svgNs2, "circle");
    circle.setAttribute("cx", String(stroke.points[0][0]));
    circle.setAttribute("cy", String(stroke.points[0][1]));
    circle.setAttribute("r", String((stroke.width ?? 2.5) / 2));
    circle.setAttribute("fill", stroke.stroke ?? "#000000");
    if (stroke.opacity !== void 0) circle.setAttribute("opacity", String(stroke.opacity));
    const original = Array.from(svg.children).find((el) => el.getAttribute("data-id") === stroke.id);
    if (original) original.replaceWith(circle);
    else svg.appendChild(circle);
  }
}

// src/preview.ts
function mountPreview(host, container, context, occurrence, options = {}) {
  const controller = new AbortController();
  let disposed = false, replay = null, url = null;
  const abort = () => controller.abort();
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "inkcommons-widget";
  container.appendChild(root);
  const release = () => {
    if (disposed) return;
    disposed = true;
    options.signal?.removeEventListener("abort", abort);
    replay?.destroy();
    replay = null;
    if (url) URL.revokeObjectURL(url);
    url = null;
    root.remove();
  };
  controller.signal.addEventListener("abort", release, { once: true });
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener("abort", abort, { once: true });
  const ready = (async () => {
    if (controller.signal.aborted) return { status: "cancelled" };
    if (!host.readAttachment) return { status: "unsupported" };
    try {
      const valid = await host.validateContext(context, { signal: controller.signal });
      if (controller.signal.aborted) return { status: "cancelled" };
      if (valid.status !== "valid") return { status: valid.status === "cancelled" ? "cancelled" : "failed", message: valid.message };
      const input = await host.readAttachment(context, occurrence, { signal: controller.signal });
      if (controller.signal.aborted) return { status: "cancelled" };
      if (input.status !== "read") return { status: input.status === "cancelled" ? "cancelled" : "failed", message: input.message };
      const source = input.content;
      if (source.length > 4e6 || /<!DOCTYPE/i.test(source)) throw new Error("Unsupported or oversized drawing.");
      const format = drawingFormat(source);
      if (format === "inkml") {
        const drawing = fromInkml(source, { preserveCoordinates: true, minWidth: 1200, minHeight: 800 });
        if (!drawing.shapes.length) {
          const warning = doc.createElement("p");
          warning.className = "inkcommons-warning";
          warning.textContent = "This InkML sketch is empty.";
          root.append(warning);
        } else {
          const canvas = doc.createElement("div");
          canvas.className = "inkcommons-picture";
          const svg = surface(drawing, { crop: options.crop ?? true, padding: options.padding }, doc);
          canvas.append(svg);
          root.append(canvas);
          const controls = doc.createElement("div");
          root.append(controls);
          replay = new ReplayControls(controls, drawing, (current) => render(svg, current), options.icon);
        }
      } else if (format === "svg") {
        requireSafeSvg(source);
        if (await drawingStatus(source) !== "drawing") return { status: "unsupported" };
        const picture = await drawingSvg(source);
        if (controller.signal.aborted) return { status: "cancelled" };
        if (!picture) return { status: "unsupported" };
        requireSafeSvg(picture);
        url = URL.createObjectURL(new Blob([picture], { type: "image/svg+xml" }));
        const image = doc.createElement("img");
        image.alt = "Drawing";
        image.src = url;
        root.append(image);
        const warning = doc.createElement("p");
        warning.className = "inkcommons-warning";
        warning.textContent = "Composite replay is not available.";
        root.append(warning);
      } else return { status: "unsupported" };
      if (controller.signal.aborted || disposed) return { status: "cancelled" };
      const report = async (operation) => {
        let result;
        try {
          result = await operation;
        } catch (error) {
          result = { status: "failed", message: error instanceof Error ? error.message : String(error) };
        }
        try {
          options.onResult?.(result);
        } catch {
        }
      };
      if (options.edit && host.replaceAttachmentConditionally) {
        const edit = doc.createElement("button");
        edit.type = "button";
        edit.className = "inkcommons-action";
        edit.setAttribute("aria-label", "Edit drawing");
        edit.title = "Edit drawing";
        edit.textContent = "\u270E";
        edit.addEventListener("click", () => {
          void report(options.edit(controller.signal));
        });
        root.append(edit);
      }
      if (options.remove && host.removeReferenceConditionally) {
        const details = doc.createElement("details");
        details.className = "inkcommons-menu";
        const summary = doc.createElement("summary");
        summary.setAttribute("aria-label", "More drawing actions");
        summary.title = "More drawing actions";
        summary.textContent = "\u22EF";
        details.append(summary);
        const add = (label, deleteAttachment) => {
          const item = doc.createElement("button");
          item.type = "button";
          item.textContent = label;
          item.addEventListener("click", () => {
            details.open = false;
            void report(options.remove(deleteAttachment, controller.signal));
          });
          details.append(item);
        };
        add("Remove from note", false);
        if (host.trashAttachmentConditionally && host.confirm) add("Remove from note and delete file", true);
        root.append(details);
      }
      return { status: "ready" };
    } catch (error) {
      return controller.signal.aborted ? { status: "cancelled" } : { status: "failed", message: error instanceof Error ? error.message : String(error) };
    }
  })();
  return { ready, dispose() {
    controller.abort();
    release();
  } };
}

// src/plugin.ts
var textError2 = (error) => error instanceof Error ? error.message : String(error);
var cancelled = () => ({ status: "cancelled" });
var failed = (error) => ({ status: "failed", message: textError2(error) });
function safeSource(source) {
  if (source.length > 4e6 || /<!DOCTYPE/i.test(source)) throw new Error("Unsupported or oversized drawing.");
  if (drawingFormat2(source) === "svg") requireSafeSvg(source);
}
function deepFreeze(value) {
  if (typeof value === "object" && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}
function createInkCommonsPlugin(host, options = {}) {
  let disposed = false;
  const pending = /* @__PURE__ */ new Set();
  const previews = /* @__PURE__ */ new Set();
  const editor = options.editor ?? {
    edit: editDrawingResult,
    async create(container, source, editorOptions2) {
      const text = await editDrawing(container, source, editorOptions2);
      if (text === null) return { status: "cancelled" };
      return text === source ? { status: "unchanged" } : { status: "saved", text };
    }
  };
  const acquire = (external) => {
    const controller = new AbortController();
    pending.add(controller);
    const abort = () => controller.abort();
    if (disposed || external?.aborted) abort();
    else external?.addEventListener("abort", abort, { once: true });
    return { signal: controller.signal, done: () => {
      pending.delete(controller);
      external?.removeEventListener("abort", abort);
    } };
  };
  const objectTokens = /* @__PURE__ */ new WeakMap(), valueTokens = /* @__PURE__ */ new Map();
  let nextToken = 0;
  const occurrenceKey = (occurrence) => {
    const map = typeof occurrence === "object" && occurrence !== null || typeof occurrence === "function" ? objectTokens : valueTokens;
    if (!map.has(occurrence)) map.set(occurrence, nextToken++);
    return map.get(occurrence);
  };
  const drawingKey = (context, occurrence) => JSON.stringify([context.vaultId, context.noteId, occurrenceKey(occurrence)]);
  const generations = /* @__PURE__ */ new Map();
  const generation = (context, occurrence) => String(generations.get(drawingKey(context, occurrence)) ?? 0);
  const changed = (context, occurrence) => {
    const key = drawingKey(context, occurrence);
    generations.set(key, (generations.get(key) ?? 0) + 1);
  };
  const sessions = /* @__PURE__ */ new Set();
  const handoffs = new FormulaHandoffs(host.formula?.vocabularies ? { vocabularies: host.formula.vocabularies } : {});
  let loading = null;
  let reader = null;
  const loader = new AbortController();
  const editorOptions = (signal) => ({ tool: "free", sketch: true, full: true, ink: "full", expandable: true, minWidth: 1200, minHeight: 800, signal, gridVisible: options.gridVisible, gridSpacing: options.gridSpacing, storage: host.editorStorage, renderMermaid: host.renderMermaid });
  const validate = async (context, call) => {
    if (call.signal.aborted) return cancelled();
    try {
      const result = await host.validateContext(context, call);
      return result.status === "valid" ? call.signal.aborted ? cancelled() : null : result;
    } catch (error) {
      return call.signal.aborted ? cancelled() : failed(error);
    }
  };
  const insertCreated = async (context, attachment, call, insert) => {
    if (call.signal.aborted) return { status: "unlinked", attachment, reason: "cancelled" };
    try {
      const result = await insert();
      if (result.status === "inserted") return { status: "created", attachment, occurrenceToken: result.occurrenceToken };
      if (result.status === "unknown") return { status: "unknown", operation: "insert", attachment, path: result.path, message: result.message };
      return { status: "unlinked", attachment, reason: result.status };
    } catch (error) {
      return { status: "unknown", operation: "insert", attachment, message: textError2(error) };
    }
  };
  const createFile = async (context, content, format, call, insert) => {
    if (call.signal.aborted) return cancelled();
    try {
      const created = await host.createAttachmentConditionally(context, { content, format }, call);
      if (created.status === "unknown") return { status: "unknown", operation: "create", attachment: created.attachment, path: created.path, message: created.message };
      if (created.status !== "created") return created;
      return insertCreated(context, created.attachment, call, () => insert(created.attachment));
    } catch (error) {
      return { status: "unknown", operation: "create", message: textError2(error) };
    }
  };
  const read = async (context, occurrence, call) => {
    if (!host.readAttachment) return { status: "unsupported" };
    try {
      return await host.readAttachment(context, occurrence, call);
    } catch (error) {
      return call.signal.aborted ? cancelled() : failed(error);
    }
  };
  const replace = async (context, occurrenceToken, attachment, content, format, call) => {
    if (!host.replaceAttachmentConditionally) return { status: "unsupported" };
    if (call.signal.aborted) return cancelled();
    changed(context, occurrenceToken);
    try {
      const result = await host.replaceAttachmentConditionally(context, { occurrenceToken, attachment, content, format }, call);
      return result.status === "unknown" ? { status: "unknown", operation: "replace", attachment: result.attachment ?? attachment, path: result.path, message: result.message } : result;
    } catch (error) {
      return { status: "unknown", operation: "replace", attachment, message: textError2(error) };
    }
  };
  const create = async (context, op = {}) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      if (call.signal.aborted) return cancelled();
      const storage = op.storage ?? "attachment";
      if (storage !== "attachment" && storage !== "inline") return { status: "unsupported" };
      if (storage === "inline" ? !host.insertInlineInkConditionally : !host.createAttachmentConditionally || !host.insertReferenceConditionally) return { status: "unsupported" };
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      let result;
      try {
        result = await (editor.create ?? editor.edit)(host.editorContainer(context), toInkml(emptyDrawing(1200, 800)), editorOptions(call.signal));
      } catch (error) {
        return call.signal.aborted ? cancelled() : failed(error);
      }
      if (call.signal.aborted || result.status === "cancelled") return cancelled();
      if (result.status === "emptied") return { status: "emptied" };
      const content = result.status === "unchanged" ? toInkml(emptyDrawing(1200, 800)) : result.text;
      const format = drawingFormat2(content);
      if (!format) return failed("Unsupported drawing format.");
      try {
        safeSource(content);
      } catch (error) {
        return failed(error);
      }
      if (storage === "inline" && format !== "inkml") return { status: "unsupported", format, draft: content };
      const stale = await validate(context, call);
      if (stale) return stale;
      if (storage === "inline") {
        if (call.signal.aborted) return cancelled();
        try {
          const inserted = await host.insertInlineInkConditionally(context, { content, selectionToken: context.selectionToken }, call);
          if (inserted.status === "inserted") return { status: "created-inline", occurrenceToken: inserted.occurrenceToken };
          if (inserted.status === "unknown") return { status: "unknown", operation: "insert-inline", path: inserted.path, message: inserted.message };
          return inserted;
        } catch (error) {
          return { status: "unknown", operation: "insert-inline", message: textError2(error) };
        }
      }
      return await createFile(context, content, format, call, (attachment) => host.insertReferenceConditionally(context, { attachment, selectionToken: context.selectionToken }, call));
    } finally {
      lease.done();
    }
  };
  const edit = async (context, occurrence, op = {}) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      const input = await read(context, occurrence, call);
      if (input.status !== "read") return input;
      if (call.signal.aborted) return cancelled();
      let result;
      try {
        safeSource(input.content);
        result = await editor.edit(host.editorContainer(context), input.content, editorOptions(call.signal));
      } catch (error) {
        return call.signal.aborted ? cancelled() : failed(error);
      }
      if (call.signal.aborted || result.status === "cancelled") return cancelled();
      if (result.status !== "saved") return result;
      const format = drawingFormat2(result.text);
      if (!format) return { status: "unsupported" };
      try {
        safeSource(result.text);
      } catch (error) {
        return failed(error);
      }
      return await replace(context, occurrence, input.attachment, result.text, format, call);
    } finally {
      lease.done();
    }
  };
  const remove = async (context, occurrence, op) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      if (!host.removeReferenceConditionally || !host.readAttachment) return { status: "unsupported" };
      const input = await read(context, occurrence, call);
      if (input.status !== "read") return input;
      if (op.deleteAttachment) {
        if (!host.confirm || !host.trashAttachmentConditionally) return { status: "unsupported" };
        let agreed;
        try {
          agreed = await host.confirm(context, { kind: "delete-attachment", attachment: input.attachment }, call);
        } catch (error) {
          return call.signal.aborted ? cancelled() : failed(error);
        }
        if (!agreed || call.signal.aborted) return cancelled();
      }
      if (call.signal.aborted) return cancelled();
      try {
        const result = await host.removeReferenceConditionally(context, { occurrenceToken: occurrence, attachment: input.attachment }, call);
        if (result.status === "unknown") return { status: "unknown", operation: "remove", attachment: input.attachment, path: result.path, message: result.message };
        if (result.status !== "removed") return result;
      } catch (error) {
        return { status: "unknown", operation: "remove", attachment: input.attachment, message: textError2(error) };
      }
      if (!op.deleteAttachment) return { status: "removed", attachment: "kept" };
      if (call.signal.aborted) return { status: "removed", attachment: "kept", reason: "cancelled" };
      try {
        const result = await host.trashAttachmentConditionally(context, input.attachment, call);
        if (result.status === "trashed") return { status: "removed", attachment: "trashed" };
        if (result.status === "unknown") return { status: "unknown", operation: "trash", attachment: input.attachment, path: result.path, message: result.message };
        return { status: "removed", attachment: "kept", reason: result.status };
      } catch (error) {
        return { status: "unknown", operation: "trash", attachment: input.attachment, message: textError2(error) };
      }
    } finally {
      lease.done();
    }
  };
  const flatten2 = async (context, occurrence, op) => {
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      if (op.mode !== "copy" && op.mode !== "overwrite") return { status: "unsupported" };
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      const input = await read(context, occurrence, call);
      if (input.status !== "read") return input;
      let flattened;
      try {
        safeSource(input.content);
        flattened = await flattenInkTiming(input.content);
      } catch (error) {
        return failed(error);
      }
      if (call.signal.aborted) return cancelled();
      if (flattened === null) return { status: "unsupported" };
      if (flattened === input.content) return { status: "unchanged" };
      if (op.mode === "overwrite") {
        if (!host.confirm || !host.replaceAttachmentConditionally) return { status: "unsupported" };
        let agreed;
        try {
          agreed = await host.confirm(context, { kind: "flatten-overwrite", attachment: input.attachment }, call);
        } catch (error) {
          return call.signal.aborted ? cancelled() : failed(error);
        }
        if (!agreed || call.signal.aborted) return cancelled();
        return await replace(context, occurrence, input.attachment, flattened, input.attachment.format, call);
      }
      if (!host.insertCopyReferenceConditionally || !host.createAttachmentConditionally) return { status: "unsupported" };
      const stale = await validate(context, call);
      if (stale) return stale;
      return await createFile(context, flattened, input.attachment.format, call, (attachment) => host.insertCopyReferenceConditionally(context, { occurrenceToken: occurrence, attachment }, call));
    } finally {
      lease.done();
    }
  };
  const load = async (signal) => {
    const formula = host.formula;
    if (reader) return { status: "ready", reader };
    loading ??= loadFormulaReader((artifact, call) => formula.readArtifact(artifact, call), formula.model, { signal: loader.signal, prior: formula.prior, runtime: options.formulaRuntime }).then((result) => {
      if (result.status === "ready") reader = result.reader;
      else loading = null;
      return result;
    });
    const left = new Promise((resolve) => {
      if (signal.aborted) resolve({ status: "cancelled" });
      signal.addEventListener("abort", () => resolve({ status: "cancelled" }), { once: true });
    });
    return Promise.race([loading, left]);
  };
  const readFormula = async (context, occurrence, op = {}) => {
    const formula = host.formula;
    if (!formula || !host.readAttachment) return { status: "unsupported", reason: "capability" };
    const vocabularies = formula.vocabularies ?? MATH_VOCABULARIES;
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      const revision = generation(context, occurrence);
      const input = await read(context, occurrence, call);
      if (input.status !== "read") return input;
      if (call.signal.aborted) return cancelled();
      const source = input.content;
      try {
        safeSource(source);
      } catch (error) {
        return failed(error);
      }
      if (drawingFormat2(source) !== "inkml") return { status: "unsupported", reason: "format" };
      let ink;
      try {
        ink = readRecognitionInk(source);
      } catch {
        return { status: "unsupported", reason: "format" };
      }
      const strokes = [...op.strokes ?? ink.map((_, i) => i)];
      if (!strokes.length || new Set(strokes).size !== strokes.length || strokes.some((s) => !Number.isInteger(s) || s < 0 || s >= ink.length || !ink[s].length)) {
        return { status: "unsupported", reason: "strokes" };
      }
      const annotation = readMathAnnotation(source, { vocabularies });
      if (annotation.status === "unsupported" || annotation.status === "invalid") return { status: "unsupported", reason: "annotation" };
      const stored = annotation.regions.find((r) => r.strokes.length === strokes.length && r.strokes.every((s, i) => s === strokes[i]));
      if (stored && !stored.supported) return { status: "unsupported", reason: "vocabulary" };
      let result, origin;
      if (stored?.result) {
        result = stored.result;
        origin = "stored";
      } else {
        if (annotation.regions.some((r) => r.strokes.some((s) => strokes.includes(s)))) return { status: "unsupported", reason: "strokes" };
        if (!supportsMathVocabulary(formula.model.vocabulary, vocabularies)) return { status: "unsupported", reason: "vocabulary" };
        const loaded = await load(call.signal);
        if (loaded.status === "cancelled" || call.signal.aborted) return cancelled();
        if (loaded.status !== "ready") return loaded;
        let value;
        try {
          value = await loaded.reader.recognize(strokes.map((s) => ink[s]), { signal: call.signal, ...op.maxCandidates === void 0 ? {} : { maxCandidates: op.maxCandidates } });
        } catch (error) {
          return call.signal.aborted ? cancelled() : failed(error);
        }
        if (call.signal.aborted) return cancelled();
        const check = checkMathResult(value, strokes.map((s) => ink[s].length), vocabularies);
        if (check === "unsupported-vocabulary") return { status: "unsupported", reason: "vocabulary" };
        if (check === "invalid") return failed("The maths reader returned an invalid result.");
        result = value;
        if (result.partial || result.vocabulary !== formula.model.vocabulary || result.model.id !== formula.model.model.id || result.model.version !== formula.model.model.version) {
          return failed("The maths reader does not match its pinned model.");
        }
        try {
          updateMathRegions2(source, [{ strokes, result }]);
        } catch {
          return { status: "unsupported", reason: "strokes" };
        }
        origin = "recognized";
      }
      if (!result.candidates.length) return { status: "unsupported", reason: "layout" };
      if (generation(context, occurrence) !== revision) return { status: "conflict" };
      const life = new AbortController();
      const end = () => life.abort();
      if (disposed || op.signal?.aborted) end();
      else op.signal?.addEventListener("abort", end, { once: true });
      const session = createFormulaSession({
        host,
        context,
        occurrence,
        attachment: input.attachment,
        source,
        strokes: Object.freeze(strokes),
        result: deepFreeze(structuredClone(result)),
        origin,
        ink,
        handoffs,
        document: (attachment) => JSON.stringify([context.vaultId, context.noteId, occurrenceKey(occurrence), attachment.id]),
        revision: () => generation(context, occurrence),
        changed: () => changed(context, occurrence),
        validate: (c) => validate(context, c),
        read: (c) => read(context, occurrence, c),
        acquire,
        signal: life.signal,
        onClose: () => {
          sessions.delete(session);
          op.signal?.removeEventListener("abort", end);
        }
      });
      if (session.closed) return cancelled();
      sessions.add(session);
      return { status: "ready", session };
    } finally {
      lease.done();
    }
  };
  const api = {
    create,
    edit,
    remove,
    flatten: flatten2,
    readFormula,
    mountPreview(container, context, occurrence, op = {}) {
      if (disposed) return { ready: Promise.resolve({ status: "cancelled" }), dispose() {
      } };
      const handle = mountPreview(host, container, context, occurrence, { ...op, onResult: (result) => {
        try {
          host.reportResult(result);
        } finally {
          op.onResult?.(result);
        }
      }, edit: (signal) => edit(context, occurrence, { signal }), remove: (deleteAttachment, signal) => remove(context, occurrence, { signal, deleteAttachment }) });
      previews.add(handle);
      const dispose = handle.dispose.bind(handle);
      handle.dispose = () => {
        previews.delete(handle);
        op.signal?.removeEventListener("abort", handle.dispose);
        dispose();
      };
      if (op.signal?.aborted) handle.dispose();
      else op.signal?.addEventListener("abort", handle.dispose, { once: true });
      return handle;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      loader.abort();
      for (const controller of pending) controller.abort();
      for (const preview of [...previews]) preview.dispose();
      for (const session of [...sessions]) session.close();
      handoffs.cancelDocument();
    }
  };
  return api;
}
export {
  MATH_PREVIEW_M8_17B,
  ReplayControls,
  canonicalLatex,
  createInkCommonsPlugin,
  formulaArtifacts,
  makeTimeline,
  previewBounds,
  render,
  requireSafeSvg,
  surface,
  visibleDrawing
};
