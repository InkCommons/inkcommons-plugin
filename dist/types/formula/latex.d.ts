import type { MathRelation } from '@inkcommons/core';
/**
 * Canonical LaTeX of a maths label graph, following `LabelGraph::canonical_latex` of InkCommons
 * Recognition (crates/math/src/graph.rs and latex.rs): one space-separated token sequence per
 * layout. Returns null for a graph that is not a valid layout, for instance a fraction bar that
 * lost its numerator after a correction.
 */
export declare function canonicalLatex(labels: readonly string[], relations: readonly MathRelation[]): string | null;
