import type { Drawing, FreeShape, Pt } from '@inkcommons/core';

export interface ReplayTimeline { mode: 'recorded' | 'stroke-local' | 'approximate'; duration: number; strokes: { times: number[] }[] }
export function makeTimeline(drawing: Drawing): ReplayTimeline {
  const shapes = drawing.shapes;
  const usable = shapes.every(s => s.points.length > 0 && s.time?.length === s.points.length && s.time.every((t, i, a) => Number.isFinite(t) && t >= 0 && (i === 0 || t >= a[i - 1]!)));
  if (!usable) {
    let end = 0;
    const strokes = shapes.map((s, i) => {
      const start = i ? end + 120 : 0;
      const times = s.points.map((_, n) => start + n * 20);
      end = times.at(-1) ?? start;
      return { times };
    });
    return { mode: 'approximate', duration: end, strokes };
  }
  let end = 0;
  let lastSession: number | undefined;
  let sessionBase = 0;
  let initialOffset = 0;
  let shared = true;
  const strokes = shapes.map((s, index) => {
    const session = s.timeSession;
    const offset = s.timeOffset;
    const hasClock = session !== undefined && Number.isFinite(offset) && offset! >= 0;
    if (!hasClock || session !== lastSession) {
      if (index > 0) shared = false;
      sessionBase = end;
      initialOffset = hasClock ? offset! : 0;
    }
    if (!hasClock) shared = false;
    const start = hasClock ? sessionBase + offset! - initialOffset : end;
    const first = s.time![0] ?? 0;
    const times = s.time!.map(t => Math.max(0, start + t - first));
    end = Math.max(end, times.at(-1) ?? end);
    lastSession = hasClock ? session : undefined;
    return { times };
  });
  return { mode: shared ? 'recorded' : 'stroke-local', duration: end, strokes };
}
export function visibleDrawing(drawing: Drawing, timeline: ReplayTimeline, position: number): Drawing {
  const shapes: FreeShape[] = [];
  drawing.shapes.forEach((s, i) => {
    const times = timeline.strokes[i]?.times ?? [];
    if (!times.length || position < times[0]!) return;
    let count = 0;
    while (count < times.length && times[count]! <= position) count++;
    const points: Pt[] = s.points.slice(0, count);
    const pressure = s.pressure?.length === s.points.length ? s.pressure.slice(0, count) : undefined;
    if (count < times.length && count > 0) {
      const a = s.points[count - 1]!, b = s.points[count]!;
      const fraction = (position - times[count - 1]!) / (times[count]! - times[count - 1]!);
      points.push([a[0] + (b[0] - a[0]) * fraction, a[1] + (b[1] - a[1]) * fraction]);
      if (pressure && s.pressure) pressure.push(s.pressure[count - 1]! + (s.pressure[count]! - s.pressure[count - 1]!) * fraction);
    }
    if (points.length) shapes.push({ ...s, points, ...(pressure ? { pressure } : {}) });
  });
  return { ...drawing, shapes };
}
