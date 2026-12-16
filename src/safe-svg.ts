/** Reject active content and external resources in a picture before loading it. */
export function requireSafeSvg(svg: string): void {
  if (svg.length > 4_000_000 || /<!DOCTYPE/i.test(svg)) throw new Error('Unsupported or oversized SVG.');
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') throw new Error('Invalid SVG.');
  for (const el of [doc.documentElement, ...doc.documentElement.querySelectorAll('*')]) {
    if (['script', 'foreignobject', 'style', 'animate', 'animatemotion', 'animatetransform', 'set', 'discard', 'iframe', 'object', 'embed', 'audio', 'video'].includes(el.localName.toLowerCase())) throw new Error('Active SVG content is not supported.');
    for (const attr of Array.from(el.attributes)) {
      const name = attr.localName.toLowerCase(), value = attr.value.trim();
      if (name.startsWith('on') || /javascript:|@import|expression\s*\(/i.test(value)) throw new Error('Active SVG content is not supported.');
      if ((name === 'href' || name === 'src') && !/^#[\w.-]+$/.test(value) && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=\s]+$/i.test(value)) throw new Error('External SVG resources are not supported.');
      const remaining = value.replace(/url\(\s*['"]?#[\w.-]+['"]?\s*\)/gi, '');
      if (/url\s*\(|\\/i.test(remaining)) throw new Error('External SVG resources are not supported.');
    }
  }
}
