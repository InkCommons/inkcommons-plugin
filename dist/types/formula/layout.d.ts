import type { MathRelation } from '@inkcommons/core';
/**
 * Layout tree of a maths label graph, following `LabelGraph::to_tree` of InkCommons Recognition
 * (crates/math/src/graph.rs). Every node keeps the index of the symbol it stands for. Returns null
 * for a graph that is not a valid layout, for instance a fraction bar that lost its numerator.
 */
export type Slot = MathRelation['relation'];
export type Row = Node[];
export interface Scripts {
    sub?: Row;
    sup?: Row;
}
export type Node = {
    kind: 'symbol';
    index: number;
    label: string;
    scripts: Scripts;
} | {
    kind: 'fraction';
    index: number;
    numerator: Row;
    denominator: Row;
} | {
    kind: 'root';
    index: number;
    root?: Row;
    radicand: Row;
    scripts: Scripts;
} | {
    kind: 'decorated';
    index: number;
    decoration: string;
    body: Row;
    scripts: Scripts;
};
/** Symbols whose scripts are limits above and below. */
export declare const LIMITS: Set<string>;
export declare function layoutTree(labels: readonly string[], relations: readonly MathRelation[]): Row | null;
/** Number of symbols of a row. */
export declare function count(row: Row): number;
