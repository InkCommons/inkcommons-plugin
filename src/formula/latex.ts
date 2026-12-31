import type { MathRelation } from '@inkcommons/core';
import { count, layoutTree, type Row, type Scripts } from './layout';

/**
 * Canonical LaTeX of a maths label graph, following `LabelGraph::canonical_latex` of InkCommons
 * Recognition (crates/math/src/graph.rs and latex.rs): one space-separated token sequence per
 * layout. Returns null for a graph that is not a valid layout, for instance a fraction bar that
 * lost its numerator after a correction.
 */
export function canonicalLatex(labels: readonly string[], relations: readonly MathRelation[]): string | null {
  const tree = layoutTree(labels, relations);
  return tree && write(tree);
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
        if (node.root) {
          // A closing bracket inside the index must be braced.
          out.push('[');
          for (const part of node.root) {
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
