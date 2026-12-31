import type { RecognitionInk } from '@inkcommons/core';
type Point = {
    readonly x: number;
    readonly y: number;
};
/**
 * Trace ordinals of the strokes a lasso loop takes, as the shared editor's lasso does: the strokes
 * with at least half of their points inside the loop, in document order. `strokes` limits the
 * choice, every non-empty trace by default. A loop has three points at least.
 */
export declare function strokesInLoop(ink: RecognitionInk, loop: readonly Point[], strokes?: readonly number[]): number[];
/**
 * Let the writer choose the strokes of a formula: a loop drawn with a pointer, a click on a
 * stroke, or the keyboard. Resolves with trace ordinals in writing order, the order of a stored
 * region when the selection is exactly that region, or null when the writer cancels or the
 * signal aborts. The view is removed when it settles.
 */
export declare function mountStrokeSelection(container: HTMLElement, ink: RecognitionInk, options: {
    regions: readonly (readonly number[])[];
    strokes?: readonly number[];
    signal: AbortSignal;
}): Promise<number[] | null>;
export {};
