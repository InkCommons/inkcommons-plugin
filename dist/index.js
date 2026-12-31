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
  pairs: pairs2,
  pairsAlphabet,
  context,
  contextAlphabet,
  model = { id: "inkcommons-math-stroke-model", version: "local" },
  prior,
  priorWeight
}) {
  const files = [pairs2, pairsAlphabet, context, contextAlphabet];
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
  receive(api, api.load_math(pairs2.length, pairsAlphabet.length, context.length, contextAlphabet.length));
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

// src/formula/select.ts
var svgNs = "http://www.w3.org/2000/svg";
function inside(p, loop) {
  let result = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const a = loop[i], b = loop[j];
    if (a.y > p.y !== b.y > p.y && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}
function strokesInLoop(ink, loop, strokes) {
  if (loop.length < 3) return [];
  const pool = strokes ? [...new Set(strokes)].sort((a, b) => a - b) : ink.map((_, i) => i);
  return pool.filter((i) => {
    const points = ink[i] ?? [];
    return points.length > 0 && points.filter((p) => inside(p, loop)).length * 2 >= points.length;
  });
}
function mountStrokeSelection(container, ink, options) {
  const doc = container.ownerDocument;
  const available = ink.flatMap((points, i) => points.length ? [i] : []);
  const regionOf = /* @__PURE__ */ new Map();
  options.regions.forEach((region, r) => {
    for (const s of region) regionOf.set(s, r);
  });
  const selected = new Set((options.strokes ?? []).filter((s) => available.includes(s)));
  let cursor = null;
  const el = (tag, className, text) => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (text !== void 0) node.textContent = text;
    return node;
  };
  const root = el("div", "inkcommons-formula-select");
  root.setAttribute("role", "group");
  root.setAttribute("aria-label", "Choose the strokes of a formula");
  const help = el("p", "inkcommons-formula-help", "Draw a loop around the strokes of the formula, or click a stroke. Hold Shift to add to the selection.");
  const svg = doc.createElementNS(svgNs, "svg");
  svg.setAttribute("class", "inkcommons-formula-ink");
  svg.setAttribute("role", "group");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("aria-label", "Drawing. Arrow keys move between strokes, Space selects a stroke, Enter reads the selection.");
  svg.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight Home End Space Enter Escape Control+A");
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const i of available) for (const p of ink[i]) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const size = Math.max(maxX - minX, maxY - minY, 1), pad = size * 0.05 + 2;
  if (Number.isFinite(minX)) svg.setAttribute("viewBox", `${minX - pad} ${minY - pad} ${maxX - minX + 2 * pad} ${maxY - minY + 2 * pad}`);
  const width = size / 120 + 1;
  const polyline = (points, className, strokeWidth) => {
    const path = doc.createElementNS(svgNs, "polyline");
    path.setAttribute("class", className);
    path.setAttribute("points", (points.length === 1 ? [points[0], points[0]] : points).map((p) => `${p.x},${p.y}`).join(" "));
    path.setAttribute("fill", "none");
    path.setAttribute("stroke-linecap", "round");
    path.setAttribute("stroke-linejoin", "round");
    path.setAttribute("stroke-width", String(strokeWidth));
    return path;
  };
  const paths = /* @__PURE__ */ new Map();
  const hits = doc.createElementNS(svgNs, "g");
  for (const i of available) {
    const path = polyline(ink[i], "inkcommons-formula-stroke", width);
    path.setAttribute("data-trace", String(i));
    if (regionOf.has(i)) path.classList.add("is-region");
    paths.set(i, path);
    svg.append(path);
    const hit = polyline(ink[i], "inkcommons-formula-target", width * 6);
    hit.setAttribute("data-trace", String(i));
    hit.setAttribute("stroke", "transparent");
    hits.append(hit);
  }
  const overlay = doc.createElementNS(svgNs, "g");
  svg.append(overlay, hits);
  const hint = el("p", "inkcommons-formula-hint");
  hint.setAttribute("aria-live", "polite");
  const stored = el("div", "inkcommons-formula-regions");
  stored.setAttribute("role", "group");
  stored.setAttribute("aria-label", "Stored formulas");
  const actions = el("div", "inkcommons-formula-actions");
  const status = el("p", "inkcommons-formula-status");
  status.setAttribute("role", "status");
  const button = (label, onClick) => {
    const b = el("button", "inkcommons-action", label);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };
  options.regions.forEach((region, r) => stored.append(button(`Stored formula ${r + 1}`, () => {
    selected.clear();
    for (const s of region) selected.add(s);
    paint();
  })));
  const read = button("Read formula", () => confirm());
  actions.append(button("Select all", () => {
    for (const s of available) selected.add(s);
    paint();
  }), button("Clear", () => {
    selected.clear();
    paint();
  }), read, button("Cancel", () => settle(null)));
  root.append(help, svg, hint, ...options.regions.length ? [stored] : [], actions, status);
  container.append(root);
  const strokes = () => {
    const list = available.filter((s) => selected.has(s));
    const touched = new Set(list.flatMap((s) => regionOf.has(s) ? [regionOf.get(s)] : []));
    for (const r of touched) {
      const region = options.regions[r];
      if (region.length === list.length && region.every((s) => selected.has(s))) return [...region];
      if (!region.every((s) => selected.has(s))) return null;
    }
    return touched.size ? null : list;
  };
  const describe = () => {
    hint.textContent = cursor === null ? "" : `Stroke ${cursor + 1} of ${available.length}${selected.has(available[cursor]) ? ", selected" : ""}`;
  };
  const paint = () => {
    for (const [i, path] of paths) path.classList.toggle("is-selected", selected.has(i));
    overlay.replaceChildren();
    if (cursor !== null) {
      const path = polyline(ink[available[cursor]], "inkcommons-formula-cursor", width * 2.5);
      overlay.append(path);
    }
    const list = strokes();
    read.disabled = !list?.length;
    status.textContent = !selected.size ? "No stroke selected." : list ? `${list.length} ${list.length === 1 ? "stroke" : "strokes"} selected.` : "The selection cuts a stored formula. Select all of its strokes or none.";
    describe();
  };
  let resolve;
  const result = new Promise((r) => {
    resolve = r;
  });
  let settled = false;
  const settle = (value) => {
    if (settled) return;
    settled = true;
    options.signal.removeEventListener("abort", abort);
    root.remove();
    resolve(value);
  };
  const abort = () => settle(null);
  const confirm = () => {
    const list = strokes();
    if (list?.length) settle(list);
  };
  const toSvg = (event) => {
    const matrix = svg.getScreenCTM?.();
    if (!matrix || typeof DOMPoint === "undefined") return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    return { x: p.x, y: p.y };
  };
  let drag = null;
  svg.addEventListener("pointerdown", (event) => {
    if (event.button !== 0 || drag) return;
    const p = toSvg(event);
    drag = { id: event.pointerId, start: { x: event.clientX, y: event.clientY }, loop: p ? [p] : [], path: null, moved: false };
    try {
      svg.setPointerCapture(event.pointerId);
    } catch {
    }
    event.preventDefault();
    svg.focus({ preventScroll: true });
  });
  svg.addEventListener("pointermove", (event) => {
    if (!drag || event.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(event.clientX - drag.start.x, event.clientY - drag.start.y) < 6) return;
    drag.moved = true;
    const p = toSvg(event);
    if (!p) return;
    drag.loop.push(p);
    drag.path?.remove();
    drag.path = polyline([...drag.loop, drag.loop[0]], "inkcommons-formula-lasso", width);
    overlay.append(drag.path);
  });
  const end = (event, cancelled2) => {
    if (!drag || event.pointerId !== drag.id) return;
    const done = drag;
    drag = null;
    done.path?.remove();
    if (cancelled2) return;
    const add = event.shiftKey || event.ctrlKey || event.metaKey;
    if (!done.moved) {
      const node = typeof event.target?.closest === "function" ? event.target.closest("[data-trace]") : null;
      const trace = node ? Number(node.getAttribute("data-trace")) : NaN;
      if (available.includes(trace)) {
        if (selected.has(trace)) selected.delete(trace);
        else selected.add(trace);
      } else if (!add) selected.clear();
    } else {
      const picked = strokesInLoop(ink, done.loop, available);
      if (!add) selected.clear();
      for (const s of picked) selected.add(s);
    }
    paint();
  };
  svg.addEventListener("pointerup", (event) => end(event, false));
  svg.addEventListener("pointercancel", (event) => end(event, true));
  svg.addEventListener("keydown", (event) => {
    const last = available.length - 1;
    const move = (next) => {
      cursor = Math.max(0, Math.min(last, next));
      paint();
    };
    if (!available.length) return;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") move(cursor === null ? 0 : cursor + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") move(cursor === null ? last : cursor - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(last);
    else if (event.key === " " && cursor !== null) {
      const s = available[cursor];
      if (selected.has(s)) selected.delete(s);
      else selected.add(s);
      paint();
    } else if ((event.key === "a" || event.key === "A") && (event.ctrlKey || event.metaKey)) {
      for (const s of available) selected.add(s);
      paint();
    } else if (event.key === "Enter") confirm();
    else if (event.key === "Escape") settle(null);
    else return;
    event.preventDefault();
  });
  svg.addEventListener("blur", () => {
    cursor = null;
    paint();
  });
  if (options.signal.aborted) settle(null);
  else {
    options.signal.addEventListener("abort", abort, { once: true });
    paint();
  }
  return result;
}

// src/formula/session.ts
import { mathVocabularyLabels as mathVocabularyLabels2, updateMathRegions } from "@inkcommons/core";

// src/formula/layout.ts
var MAX_DEPTH = 32;
var LIMITS = /* @__PURE__ */ new Set(["\\sum", "\\prod", "\\lim"]);
var INTEGRALS = /* @__PURE__ */ new Set(["\\int", "\\iint"]);
var DECORATED_BY = { "\\overrightarrow": "Below", "\\overleftarrow": "Below", "\\overline": "Below", "\\underline": "Above" };
var Invalid = class extends Error {
};
function layoutTree(labels, relations) {
  try {
    return tree(labels, relations);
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
  const node = (index, depth) => {
    const c = children[index], label = labels[index];
    const sub = (slot) => slot === void 0 ? void 0 : row(slot, depth + 1);
    if (label === "-" && (c.Above !== void 0 || c.Below !== void 0)) {
      if (c.Above === void 0 || c.Below === void 0 || c.Sup !== void 0 || c.Sub !== void 0 || c.Inside !== void 0) throw new Invalid();
      return { kind: "fraction", index, numerator: row(c.Above, depth + 1), denominator: row(c.Below, depth + 1) };
    }
    if (label === "\\sqrt") {
      if (c.Below !== void 0 || c.Inside === void 0) throw new Invalid();
      return { kind: "root", index, root: sub(c.Above), radicand: row(c.Inside, depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    const body = DECORATED_BY[label];
    if (body) {
      for (const slot of ["Above", "Below", "Inside"]) if (slot !== body && c[slot] !== void 0) throw new Invalid();
      if (c[body] === void 0) throw new Invalid();
      return { kind: "decorated", index, decoration: label, body: row(c[body], depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    if (c.Inside !== void 0) throw new Invalid();
    if (!LIMITS.has(label) && !INTEGRALS.has(label) && (c.Above !== void 0 || c.Below !== void 0)) throw new Invalid();
    if (c.Sub !== void 0 && c.Below !== void 0 || c.Sup !== void 0 && c.Above !== void 0) throw new Invalid();
    return { kind: "symbol", index, label, scripts: { sub: sub(c.Sub ?? c.Below), sup: sub(c.Sup ?? c.Above) } };
  };
  const result = row(roots[0], 0);
  if (seen.size !== n) throw new Invalid();
  return result;
}
function count(row) {
  const scripts = (s) => (s.sub ? count(s.sub) : 0) + (s.sup ? count(s.sup) : 0);
  return row.reduce((total, node) => total + 1 + (node.kind === "symbol" ? scripts(node.scripts) : node.kind === "fraction" ? count(node.numerator) + count(node.denominator) : node.kind === "root" ? (node.root ? count(node.root) : 0) + count(node.radicand) + scripts(node.scripts) : count(node.body) + scripts(node.scripts)), 0);
}

// src/formula/latex.ts
function canonicalLatex(labels, relations) {
  const tree2 = layoutTree(labels, relations);
  return tree2 && write(tree2);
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
        if (node.root) {
          out.push("[");
          for (const part of node.root) {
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

// src/formula/mathml.ts
import { mathVocabularyLabels, MATH_VOCABULARY_V2 } from "@inkcommons/core";
var MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
var pairs = (list) => {
  const words = list.split(" ");
  return words.flatMap((w, i) => i % 2 ? [] : [[w, words[i + 1]]]);
};
var GREEK = pairs("\\alpha \u03B1 \\beta \u03B2 \\gamma \u03B3 \\delta \u03B4 \\epsilon \u03B5 \\theta \u03B8 \\lambda \u03BB \\mu \u03BC \\pi \u03C0 \\rho \u03C1 \\sigma \u03C3 \\tau \u03C4 \\phi \u03C6 \\omega \u03C9 \\Delta \u0394 \\Sigma \u03A3 \\Pi \u03A0 \\Omega \u03A9 \\zeta \u03B6 \\eta \u03B7 \\iota \u03B9 \\kappa \u03BA \\nu \u03BD \\xi \u03BE \\upsilon \u03C5 \\chi \u03C7 \\psi \u03C8 \\vartheta \u03D1 \\varpi \u03D6 \\varrho \u03F1 \\varsigma \u03C2 \\Gamma \u0393 \\Theta \u0398 \\Lambda \u039B \\Xi \u039E \\Upsilon \u03A5 \\Phi \u03A6 \\Psi \u03A8");
var SETS = pairs("\\mathbb{N} \u2115 \\mathbb{Z} \u2124 \\mathbb{D} \u{1D53B} \\mathbb{Q} \u211A \\mathbb{R} \u211D \\mathbb{C} \u2102");
var OTHER = pairs("- \u2212 \\pm \xB1 \\times \xD7 \\div \xF7 \\cdot \xB7 ' \u2032 \\neq \u2260 \\leq \u2264 \\geq \u2265 \\approx \u2248 \\to \u2192 \\{ { \\} } \\sqrt \u221A \\sum \u2211 \\prod \u220F \\int \u222B \\lim lim \\infty \u221E \\overrightarrow \u2192 \\overleftarrow \u2190 \\lVert \u2016 \\rVert \u2016 \\wedge \u2227 \\perp \u22A5 \\imath \u0131 \\jmath \u0237 \\Rightarrow \u21D2 \\Leftarrow \u21D0 \\Leftrightarrow \u21D4 \\leftarrow \u2190 \\leftrightarrow \u2194 \\exists \u2203 \\nexists \u2204 \\forall \u2200 \\neg \xAC \\in \u2208 \\notin \u2209 \\ni \u220B \\not\\ni \u220C \\cup \u222A \\cap \u2229 \\subset \u2282 \\subseteq \u2286 \\complement \u2201 \\overline \u203E \\underline _ \\partial \u2202 \\iint \u222C \\ell \u2113");
var FUNCTIONS = ["\\sin", "\\cos", "\\tan", "\\log", "\\ln", "\\exp", "\\arcsin", "\\arccos", "\\arctan", "\\arg"];
var TEXT = new Map([...GREEK, ...SETS, ...OTHER, ...FUNCTIONS.map((f) => [f, f.slice(1)])]);
var IDENTIFIERS = new Set([...GREEK, ...SETS].map(([label]) => label).concat(FUNCTIONS, ["\\imath", "\\jmath", "\\ell", "\\lim", "\\infty", "\\partial"]));
var known;
var Invalid2 = class extends Error {
};
function canonicalMathml(labels, relations) {
  const tree2 = layoutTree(labels, relations);
  if (!tree2) return null;
  try {
    return `<math xmlns="${MATHML_NAMESPACE}">${write2(tree2)}</math>`;
  } catch (error) {
    if (error instanceof Invalid2) return null;
    throw error;
  }
}
function write2(tree2) {
  let next = 0;
  const take = (node2) => {
    if (node2.index !== next) throw new Invalid2();
    return next++;
  };
  const elements = (row) => row.map(node).join("");
  const argument = (row) => row.length === 1 ? node(row[0]) : `<mrow>${elements(row)}</mrow>`;
  const attach = (base, scripts, limits) => {
    const sub = scripts.sub && argument(scripts.sub), sup = scripts.sup && argument(scripts.sup);
    const tag = sub && sup ? limits ? "munderover" : "msubsup" : sub ? limits ? "munder" : "msub" : sup ? limits ? "mover" : "msup" : "";
    return tag ? `<${tag}>${base}${sub ?? ""}${sup ?? ""}</${tag}>` : base;
  };
  function node(n) {
    if (n.kind === "symbol") {
      const base = token(n.label, take(n));
      return attach(base, n.scripts, LIMITS.has(n.label));
    }
    const index = take(n);
    if (n.kind === "fraction") {
      const numerator = argument(n.numerator);
      return `<mfrac data-symbol="${index}">${numerator}${argument(n.denominator)}</mfrac>`;
    }
    if (n.kind === "root") {
      if (!n.root) return attach(`<msqrt data-symbol="${index}">${elements(n.radicand)}</msqrt>`, n.scripts, false);
      const root = argument(n.root);
      return attach(`<mroot data-symbol="${index}">${argument(n.radicand)}${root}</mroot>`, n.scripts, false);
    }
    const mark = token(n.decoration, index), body = argument(n.body);
    return attach(n.decoration === "\\underline" ? `<munder accentunder="true">${body}${mark}</munder>` : `<mover accent="true">${body}${mark}</mover>`, n.scripts, false);
  }
  return elements(tree2);
}
function token(label, index) {
  known ??= new Set(mathVocabularyLabels(MATH_VOCABULARY_V2));
  if (!known.has(label)) throw new Invalid2();
  const element = /^[0-9]$/.test(label) ? "mn" : /^[A-Za-z]$/.test(label) || IDENTIFIERS.has(label) ? "mi" : "mo";
  const text = (TEXT.get(label) ?? label).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<${element} data-symbol="${index}">${text}</${element}>`;
}

// src/formula/preview.ts
var svgNs2 = "http://www.w3.org/2000/svg";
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
  const svg = doc.createElementNS(svgNs2, "svg");
  svg.setAttribute("class", "inkcommons-formula-ink");
  svg.setAttribute("role", "group");
  svg.setAttribute("tabindex", "0");
  svg.setAttribute("aria-label", "Handwritten formula. Arrow keys move between strokes, Enter selects the symbol of a stroke.");
  svg.setAttribute("aria-keyshortcuts", "ArrowLeft ArrowRight Home End Enter Space Escape");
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
    const path = doc.createElementNS(svgNs2, "polyline");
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
  const overlay = doc.createElementNS(svgNs2, "g");
  svg.append(overlay);
  const targets = doc.createElementNS(svgNs2, "g");
  targets.setAttribute("class", "inkcommons-formula-targets");
  svg.append(targets);
  const hint = el("p", "inkcommons-formula-hint");
  hint.setAttribute("aria-live", "polite");
  root.append(svg, hint);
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
  let hovered = [];
  let cursor = null;
  let renderToken = 0;
  let firstRender;
  const ready = new Promise((resolve) => {
    firstRender = resolve;
  });
  const highlight = (ranges, className, into = overlay) => {
    for (const r of ranges) {
      const path = line(r.trace, r.start, r.end, className);
      if (path) into.append(path);
    }
  };
  const owners = (trace) => session.reading().symbols.filter((s) => s.ink.some((r) => r.trace === trace)).map((s) => s.index);
  const symbolAt = (target, scope) => {
    const node = target && typeof target.closest === "function" ? target.closest("[data-symbol]") : null;
    if (!node || !scope.contains(node)) return null;
    const value = node.getAttribute("data-symbol") ?? "";
    const index = /^\d+$/.test(value) ? Number(value) : -1;
    return session.reading().symbols[index] ? index : null;
  };
  const one = (index) => index === null ? [] : [index];
  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
  const paint = () => {
    if (controller.signal.aborted) return;
    const reading = session.reading();
    overlay.replaceChildren();
    highlight(reading.unassigned, "inkcommons-formula-unassigned");
    for (const index of hovered) if (index !== focused && reading.symbols[index]) highlight(reading.symbols[index].ink, "inkcommons-formula-hover");
    if (focused !== null && reading.symbols[focused]) highlight(reading.symbols[focused].ink, "inkcommons-formula-highlight");
    const trace = cursor === null ? void 0 : session.strokes[cursor];
    if (trace !== void 0) {
      const path = line(trace, 0, Infinity, "inkcommons-formula-cursor");
      if (path) overlay.append(path);
    }
    for (const b of symbols.querySelectorAll("button")) b.classList.toggle("is-linked", hovered.includes(Number(b.getAttribute("data-symbol"))));
    for (const node of rendering.querySelectorAll("[data-symbol]")) {
      const index = symbolAt(node, rendering);
      node.classList.toggle("inkcommons-formula-linked", index !== null && (index === focused || hovered.includes(index)));
    }
  };
  const hover = (next) => {
    if (!sameList(next, hovered)) {
      hovered = next;
      paint();
    }
  };
  const choose = (index) => {
    focused = index !== null && focused === index ? null : index;
    draw();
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
    const token2 = ++renderToken;
    const reading = session.reading();
    let used = "latex";
    const renderer = host.formula?.renderFormula;
    if (!renderer) fallback(reading.latex);
    else {
      try {
        const out = await renderer({ latex: reading.latex, ...reading.mathml ? { mathml: reading.mathml } : {}, document: doc }, { signal: controller.signal });
        if (token2 !== renderToken || controller.signal.aborted) return;
        if (out.status === "rendered") {
          rendering.replaceChildren(out.element);
          used = "host";
          paint();
        } else fallback(reading.latex);
      } catch {
        if (token2 !== renderToken || controller.signal.aborted) return;
        fallback(reading.latex);
      }
    }
    firstRender({ status: "ready", rendered: used });
  };
  const draw = () => {
    if (controller.signal.aborted) return;
    const reading = session.reading();
    const active = doc.activeElement, again = active && symbols.contains(active) ? active.getAttribute("data-symbol") : null;
    targets.replaceChildren();
    for (const symbol of reading.symbols) {
      const before = targets.childElementCount;
      highlight(symbol.ink, "inkcommons-formula-target", targets);
      for (const path of [...targets.children].slice(before)) {
        path.setAttribute("data-symbol", String(symbol.index));
        path.setAttribute("stroke", "transparent");
        path.setAttribute("stroke-width", String(Number(width) * 5));
      }
    }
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
      const b = button(symbol.label, `Symbol ${symbol.index + 1}: ${symbol.label}${symbol.corrected ? ` (read as ${symbol.original})` : ""}`, () => choose(symbol.index));
      b.setAttribute("aria-pressed", String(focused === symbol.index));
      b.setAttribute("data-symbol", String(symbol.index));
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
    if (again !== null) symbols.querySelector(`button[data-symbol="${again}"]`)?.focus();
    paint();
  };
  svg.addEventListener("pointerover", (event) => hover(one(symbolAt(event.target, targets))));
  svg.addEventListener("pointerleave", () => hover(cursor === null ? [] : owners(session.strokes[cursor])));
  svg.addEventListener("click", (event) => {
    const index = symbolAt(event.target, targets);
    if (index !== null) choose(index);
  });
  const describe = () => {
    if (cursor === null) {
      hint.textContent = "";
      return;
    }
    const reading = session.reading(), own = owners(session.strokes[cursor]);
    hint.textContent = `Stroke ${cursor + 1} of ${session.strokes.length}: ${own.length ? own.map((i) => reading.symbols[i].label).join(", ") : "not part of a symbol"}`;
  };
  svg.addEventListener("keydown", (event) => {
    const last = session.strokes.length - 1;
    const move = (next) => {
      cursor = Math.max(0, Math.min(last, next));
      hovered = owners(session.strokes[cursor]);
      describe();
      paint();
    };
    if (event.key === "ArrowRight" || event.key === "ArrowDown") move(cursor === null ? 0 : cursor + 1);
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") move(cursor === null ? last : cursor - 1);
    else if (event.key === "Home") move(0);
    else if (event.key === "End") move(last);
    else if ((event.key === "Enter" || event.key === " ") && cursor !== null) {
      const own = owners(session.strokes[cursor]);
      if (own.length) choose(own[0]);
    } else if (event.key === "Escape" && cursor !== null) {
      cursor = null;
      hovered = [];
      describe();
      paint();
    } else return;
    event.preventDefault();
  });
  svg.addEventListener("blur", () => {
    cursor = null;
    hovered = [];
    describe();
    paint();
  });
  const renderedHover = (event) => hover(one(symbolAt(event.target, rendering)));
  rendering.addEventListener("pointerover", renderedHover);
  rendering.addEventListener("focusin", renderedHover);
  rendering.addEventListener("pointerleave", () => hover([]));
  rendering.addEventListener("focusout", () => hover([]));
  rendering.addEventListener("click", (event) => {
    const index = symbolAt(event.target, rendering);
    if (index !== null) choose(index);
  });
  const unsubscribe = session.subscribe(() => {
    hovered = [];
    describe();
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
  const labels = mathVocabularyLabels2(result.vocabulary) ?? [];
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
  const mathmlRebuilds = (index) => {
    const candidate = result.candidates[index];
    return canonicalMathml(candidate.symbols.map((x) => x.label), candidate.relations) === candidate.mathml;
  };
  const mathmlOf = (s) => {
    const candidate = result.candidates[s.candidate];
    if (!s.corrections.size) return candidate.mathml;
    if (!mathmlRebuilds(s.candidate)) return void 0;
    return canonicalMathml(candidate.symbols.map((x, i) => s.corrections.get(i) ?? x.label), candidate.relations) ?? void 0;
  };
  const ink = (ranges) => Object.freeze(ranges.map((r) => Object.freeze({ trace: strokes[r.stroke], start: r.start, end: r.end })));
  let cached = null;
  const reading = () => {
    if (cached?.state !== state) cached = { state, reading: build(state) };
    return cached.reading;
  };
  const build = (state2) => {
    const candidate = result.candidates[state2.candidate];
    const corrected = state2.corrections.size > 0, mathml = mathmlOf(state2);
    return Object.freeze({
      candidate: state2.candidate,
      candidates: result.candidates.length,
      latex: latexOf(state2),
      corrected,
      ...mathml === void 0 ? {} : { mathml },
      symbols: Object.freeze(candidate.symbols.map((symbol, index) => Object.freeze({
        index,
        label: state2.corrections.get(index) ?? symbol.label,
        original: symbol.label,
        score: symbol.score,
        alternatives: symbol.alternatives,
        ink: ink(symbol.ink),
        corrected: state2.corrections.has(index)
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
var svgNs3 = "http://www.w3.org/2000/svg";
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
  const svg = owner.createElementNS(svgNs3, "svg");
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
    const circle = owner.createElementNS(svgNs3, "circle");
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
function strokesRevision(source, strokes) {
  const find = (text) => readMathAnnotation(text).regions.find((r) => r.strokes.length === strokes.length && r.strokes.every((s, i) => s === strokes[i]));
  try {
    const region = find(source) ?? find(updateMathRegions2(source, [{ strokes, result: null }]));
    return region ? `${strokes.join(" ")}#${region.digest}` : null;
  } catch {
    return null;
  }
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
      if (op.revision !== void 0 && strokesRevision(source, strokes) !== op.revision) return { status: "stale", reason: "selection" };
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
  const selectFormulaStrokes = async (container, context, occurrence, op = {}) => {
    const formula = host.formula;
    if (!formula || !host.readAttachment) return { status: "unsupported", reason: "capability" };
    const lease = acquire(op.signal), call = { signal: lease.signal };
    try {
      const invalid = await validate(context, call);
      if (invalid) return invalid;
      const input = await read(context, occurrence, call);
      if (input.status !== "read") return input;
      if (call.signal.aborted) return cancelled();
      try {
        safeSource(input.content);
      } catch (error) {
        return failed(error);
      }
      if (drawingFormat2(input.content) !== "inkml") return { status: "unsupported", reason: "format" };
      let ink;
      try {
        ink = readRecognitionInk(input.content);
      } catch {
        return { status: "unsupported", reason: "format" };
      }
      const annotation = readMathAnnotation(input.content, { vocabularies: formula.vocabularies ?? MATH_VOCABULARIES });
      if (annotation.status === "unsupported" || annotation.status === "invalid") return { status: "unsupported", reason: "annotation" };
      const strokes = await mountStrokeSelection(container, ink, { regions: annotation.regions.map((r) => r.strokes), strokes: op.strokes, signal: call.signal });
      if (!strokes || call.signal.aborted) return cancelled();
      const revision = strokesRevision(input.content, strokes);
      return revision === null ? failed("The selected strokes cannot form a formula region.") : { status: "selected", strokes: Object.freeze(strokes), revision };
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
    selectFormulaStrokes,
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
  canonicalMathml,
  createInkCommonsPlugin,
  formulaArtifacts,
  makeTimeline,
  previewBounds,
  render,
  requireSafeSvg,
  strokesInLoop,
  surface,
  visibleDrawing
};
