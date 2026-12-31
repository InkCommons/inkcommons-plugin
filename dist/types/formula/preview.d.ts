import type { RecognitionInk } from '@inkcommons/core';
import type { FormulaEditResult, InkHost } from '../host';
import type { FormulaSession } from './session';
export interface FormulaPreviewOptions {
    signal?: AbortSignal;
    onResult?: (result: FormulaEditResult) => void;
}
export interface FormulaPreviewHandle {
    /** Settles after the first render of the reading. */
    readonly ready: Promise<{
        status: 'ready' | 'cancelled';
        rendered: 'host' | 'latex';
    }>;
    dispose(): void;
}
/**
 * Read-only view of a formula session: the region's strokes, with the focused symbol's strokes
 * highlighted and unexplained ink marked, the host's rendering (or the LaTeX), the candidates and
 * one symbol's alternatives. Note changes happen only through the explicit edit action.
 *
 * Ink and symbols are linked both ways. Hovering a stroke, or moving to it with the arrow keys,
 * marks the symbol that owns it in the symbol list and in the rendering; clicking it, Enter or
 * Space focuses that symbol. When the host's rendering keeps the `data-symbol` attributes of the
 * MathML, hovering or clicking a rendered symbol does the same for its ink.
 */
export declare function mountFormulaPreview(session: FormulaSession, host: InkHost, ink: RecognitionInk, container: HTMLElement, options?: FormulaPreviewOptions): FormulaPreviewHandle;
