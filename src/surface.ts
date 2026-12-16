import type { Drawing } from '@inkcommons/core';
import { pictureSvg } from '@inkcommons/core/editor/host';

const svgNs = 'http://www.w3.org/2000/svg';
export interface PreviewOptions { crop?: boolean; padding?: number }
export function previewBounds(drawing: Drawing, options: PreviewOptions = {}): { x: number; y: number; width: number; height: number } {
  const original = { x: drawing.originX ?? 0, y: drawing.originY ?? 0, width: drawing.width, height: drawing.height };
  if (!options.crop) return original;
  const padding = Number.isFinite(options.padding) ? Math.max(0, options.padding!) : 20;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const shape of drawing.shapes) {
    const width = Number.isFinite(shape.width) ? Math.max(0, shape.width!) : 2.5;
    const hasPressure = shape.pressure?.length === shape.points.length;
    let maxPressure = hasPressure ? 0 : 0.5;
    if (hasPressure) for (const pressure of shape.pressure!) maxPressure = Math.max(maxPressure, Number.isFinite(pressure) ? Math.min(1, Math.max(0, pressure)) : 0.5);
    // The renderer smooths pressure between points, so use the stroke's largest radius.
    const radius = hasPressure ? Math.max(width / 2, width / 2 * (0.2 + 1.6 * maxPressure)) : width / 2;
    shape.points.forEach(([x, y]) => {
      if (!Number.isFinite(x) || !Number.isFinite(y)) return;
      minX = Math.min(minX, x - radius); minY = Math.min(minY, y - radius);
      maxX = Math.max(maxX, x + radius); maxY = Math.max(maxY, y + radius);
    });
  }
  if (!Number.isFinite(minX)) return original;
  const width = Math.max(32, maxX - minX + padding * 2), height = Math.max(32, maxY - minY + padding * 2);
  return { x: (minX + maxX - width) / 2, y: (minY + maxY - height) / 2, width, height };
}
export function surface(drawing: Drawing, options: PreviewOptions = {}, owner: Document = document): SVGSVGElement {
  const svg = owner.createElementNS(svgNs, 'svg');
  const bounds = previewBounds(drawing, options);
  svg.setAttribute('viewBox', `${bounds.x} ${bounds.y} ${bounds.width} ${bounds.height}`);
  svg.setAttribute('width', String(bounds.width)); svg.setAttribute('height', String(bounds.height));
  svg.setAttribute('preserveAspectRatio', 'xMinYMin meet');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', 'Handwritten sketch');
  return svg;
}
export function render(svg: SVGSVGElement, drawing: Drawing): void {
  svg.replaceChildren();
  const owner = svg.ownerDocument;
  const Parser = owner.defaultView?.DOMParser ?? DOMParser;
  const picture = new Parser().parseFromString(pictureSvg(drawing), 'image/svg+xml');
  for (const child of Array.from(picture.documentElement.children)) svg.appendChild(owner.importNode(child, true));
  for (const stroke of drawing.shapes.filter(s => s.points.length === 1)) {
    const circle = owner.createElementNS(svgNs, 'circle');
    circle.setAttribute('cx', String(stroke.points[0]![0])); circle.setAttribute('cy', String(stroke.points[0]![1]));
    circle.setAttribute('r', String((stroke.width ?? 2.5) / 2)); circle.setAttribute('fill', stroke.stroke ?? '#000000');
    if (stroke.opacity !== undefined) circle.setAttribute('opacity', String(stroke.opacity));
    const original = Array.from(svg.children).find(el => el.getAttribute('data-id') === stroke.id);
    if (original) original.replaceWith(circle); else svg.appendChild(circle);
  }
}
