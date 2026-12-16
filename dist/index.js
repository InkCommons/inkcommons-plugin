// src/plugin.ts
import { emptyDrawing, toInkml, drawingFormat as drawingFormat2, editDrawing, editDrawingResult, flattenInkTiming } from "@inkcommons/core/editor/host";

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
    let count = 0;
    while (count < times.length && times[count] <= position) count++;
    const points = s.points.slice(0, count);
    const pressure = s.pressure?.length === s.points.length ? s.pressure.slice(0, count) : void 0;
    if (count < times.length && count > 0) {
      const a = s.points[count - 1], b = s.points[count];
      const fraction = (position - times[count - 1]) / (times[count] - times[count - 1]);
      points.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
      if (pressure && s.pressure) pressure.push(s.pressure[count - 1] + (s.pressure[count] - s.pressure[count - 1]) * fraction);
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
var svgNs = "http://www.w3.org/2000/svg";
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
  const svg = owner.createElementNS(svgNs, "svg");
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
    const circle = owner.createElementNS(svgNs, "circle");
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
var textError = (error) => error instanceof Error ? error.message : String(error);
var cancelled = () => ({ status: "cancelled" });
var failed = (error) => ({ status: "failed", message: textError(error) });
function safeSource(source) {
  if (source.length > 4e6 || /<!DOCTYPE/i.test(source)) throw new Error("Unsupported or oversized drawing.");
  if (drawingFormat2(source) === "svg") requireSafeSvg(source);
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
      return { status: "unknown", operation: "insert", attachment, message: textError(error) };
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
      return { status: "unknown", operation: "create", message: textError(error) };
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
    try {
      const result = await host.replaceAttachmentConditionally(context, { occurrenceToken, attachment, content, format }, call);
      return result.status === "unknown" ? { status: "unknown", operation: "replace", attachment: result.attachment ?? attachment, path: result.path, message: result.message } : result;
    } catch (error) {
      return { status: "unknown", operation: "replace", attachment, message: textError(error) };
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
          return { status: "unknown", operation: "insert-inline", message: textError(error) };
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
        return { status: "unknown", operation: "remove", attachment: input.attachment, message: textError(error) };
      }
      if (!op.deleteAttachment) return { status: "removed", attachment: "kept" };
      if (call.signal.aborted) return { status: "removed", attachment: "kept", reason: "cancelled" };
      try {
        const result = await host.trashAttachmentConditionally(context, input.attachment, call);
        if (result.status === "trashed") return { status: "removed", attachment: "trashed" };
        if (result.status === "unknown") return { status: "unknown", operation: "trash", attachment: input.attachment, path: result.path, message: result.message };
        return { status: "removed", attachment: "kept", reason: result.status };
      } catch (error) {
        return { status: "unknown", operation: "trash", attachment: input.attachment, message: textError(error) };
      }
    } finally {
      lease.done();
    }
  };
  const flatten = async (context, occurrence, op) => {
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
  const api = {
    create,
    edit,
    remove,
    flatten,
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
      for (const controller of pending) controller.abort();
      for (const preview of [...previews]) preview.dispose();
    }
  };
  return api;
}
export {
  ReplayControls,
  createInkCommonsPlugin,
  makeTimeline,
  previewBounds,
  render,
  requireSafeSvg,
  surface,
  visibleDrawing
};
