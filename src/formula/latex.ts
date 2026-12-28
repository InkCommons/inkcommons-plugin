import type { MathRelation } from '@inkcommons/core';

/**
 * Canonical LaTeX of a maths label graph, following `LabelGraph::canonical_latex` of InkCommons
 * Recognition (crates/math/src/graph.rs and latex.rs): one space-separated token sequence per
 * layout. Returns null for a graph that is not a valid layout, for instance a fraction bar that
 * lost its numerator after a correction.
 */
type Slot = 'Right' | 'Above' | 'Below' | 'Sup' | 'Sub' | 'Inside';
type Row = Node[];
type Scripts = { sub?: Row; sup?: Row };
type Node =
  | { kind: 'symbol'; label: string; scripts: Scripts }
  | { kind: 'fraction'; numerator: Row; denominator: Row }
  | { kind: 'root'; index?: Row; radicand: Row; scripts: Scripts }
  | { kind: 'decorated'; decoration: string; body: Row; scripts: Scripts };

const MAX_DEPTH = 32;
const LIMITS = new Set(['\\sum', '\\prod', '\\lim']);
const INTEGRALS = new Set(['\\int', '\\iint']);
const DECORATED_BY: Record<string, Slot> = { '\\overrightarrow': 'Below', '\\overleftarrow': 'Below', '\\overline': 'Below', '\\underline': 'Above' };

class Invalid extends Error {}

export function canonicalLatex(labels: readonly string[], relations: readonly MathRelation[]): string | null {
  try { return write(tree(labels, relations)); }
  catch (error) { if (error instanceof Invalid) return null; throw error; }
}

function tree(labels: readonly string[], relations: readonly MathRelation[]): Row {
  const n = labels.length;
  if (!n) throw new Invalid();
  const children: Partial<Record<Slot, number>>[] = labels.map(() => ({}));
  const parent = new Array<boolean>(n).fill(false);
  for (const { parent: p, child: c, relation } of relations) {
    if (p < 0 || c < 0 || p >= n || c >= n || p === c || parent[c] || children[p][relation] !== undefined) throw new Invalid();
    parent[c] = true;
    children[p][relation] = c;
  }
  const roots = parent.flatMap((has, i) => has ? [] : [i]);
  if (roots.length !== 1) throw new Invalid();
  const seen = new Set<number>();
  const row = (start: number, depth: number): Row => {
    if (depth > MAX_DEPTH) throw new Invalid();
    const nodes: Row = [];
    for (let current: number | undefined = start; current !== undefined; current = children[current].Right) {
      if (seen.has(current)) throw new Invalid();
      seen.add(current);
      nodes.push(node(current, depth));
    }
    return nodes;
  };
  const node = (symbol: number, depth: number): Node => {
    const c = children[symbol], label = labels[symbol];
    const sub = (slot?: number) => slot === undefined ? undefined : row(slot, depth + 1);
    if (label === '-' && (c.Above !== undefined || c.Below !== undefined)) {
      if (c.Above === undefined || c.Below === undefined || c.Sup !== undefined || c.Sub !== undefined || c.Inside !== undefined) throw new Invalid();
      return { kind: 'fraction', numerator: row(c.Above, depth + 1), denominator: row(c.Below, depth + 1) };
    }
    if (label === '\\sqrt') {
      if (c.Below !== undefined || c.Inside === undefined) throw new Invalid();
      return { kind: 'root', index: sub(c.Above), radicand: row(c.Inside, depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    const body = DECORATED_BY[label];
    if (body) {
      for (const slot of ['Above', 'Below', 'Inside'] as const) if (slot !== body && c[slot] !== undefined) throw new Invalid();
      if (c[body] === undefined) throw new Invalid();
      return { kind: 'decorated', decoration: label, body: row(c[body]!, depth + 1), scripts: { sub: sub(c.Sub), sup: sub(c.Sup) } };
    }
    if (c.Inside !== undefined) throw new Invalid();
    if (!LIMITS.has(label) && !INTEGRALS.has(label) && (c.Above !== undefined || c.Below !== undefined)) throw new Invalid();
    if ((c.Sub !== undefined && c.Below !== undefined) || (c.Sup !== undefined && c.Above !== undefined)) throw new Invalid();
    return { kind: 'symbol', label, scripts: { sub: sub(c.Sub ?? c.Below), sup: sub(c.Sup ?? c.Above) } };
  };
  const result = row(roots[0], 0);
  if (seen.size !== n) throw new Invalid();
  return result;
}

function count(row: Row): number {
  const scripts = (s: Scripts) => (s.sub ? count(s.sub) : 0) + (s.sup ? count(s.sup) : 0);
  return row.reduce((total, node) => total + 1 + (
    node.kind === 'symbol' ? scripts(node.scripts)
      : node.kind === 'fraction' ? count(node.numerator) + count(node.denominator)
        : node.kind === 'root' ? (node.index ? count(node.index) : 0) + count(node.radicand) + scripts(node.scripts)
          : count(node.body) + scripts(node.scripts)), 0);
}

function write(row: Row): string {
  const out: string[] = [];
  const group = (r: Row) => { out.push('{'); rowTokens(r); out.push('}'); };
  const scripts = (s: Scripts) => {
    if (s.sub) { out.push('_'); group(s.sub); }
    if (s.sup) { out.push('^'); group(s.sup); }
  };
  const rowTokens = (r: Row): void => {
    for (const node of r) {
      if (node.kind === 'symbol') { out.push(node.label); scripts(node.scripts); }
      else if (node.kind === 'fraction') { out.push('\\frac'); group(node.numerator); group(node.denominator); }
      else if (node.kind === 'root') {
        out.push('\\sqrt');
        if (node.index) {
          // A closing bracket inside the index must be braced.
          out.push('[');
          for (const part of node.index) {
            const bracket = part.kind === 'symbol' && part.label === ']';
            if (bracket) out.push('{');
            rowTokens([part]);
            if (bracket) out.push('}');
          }
          out.push(']');
        }
        group(node.radicand); scripts(node.scripts);
      } else {
        // One arrow in ink, two spellings: `\vec` over one symbol.
        out.push(node.decoration === '\\overrightarrow' && count(node.body) === 1 ? '\\vec' : node.decoration);
        group(node.body); scripts(node.scripts);
      }
    }
  };
  rowTokens(row);
  return out.join(' ');
}
