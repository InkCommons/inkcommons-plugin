import { type MathRelation } from '@inkcommons/core';
/** Namespace of the `math` element. */
export declare const MATHML_NAMESPACE = "http://www.w3.org/1998/Math/MathML";
/**
 * Presentation MathML of a maths label graph, following `LabelGraph::mathml` of InkCommons
 * Recognition (crates/math/src/mathml.rs) and the maths result specification: one `math` element
 * without white space, every element that stands for a symbol carrying `data-symbol` with its
 * index. Returns null for a graph that is not a valid layout, whose symbols are not in reading
 * order (so that `data-symbol` would not name the symbol) or that has a label outside the known
 * vocabularies.
 */
export declare function canonicalMathml(labels: readonly string[], relations: readonly MathRelation[]): string | null;
