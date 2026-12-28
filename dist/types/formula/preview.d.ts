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
 */
export declare function mountFormulaPreview(session: FormulaSession, host: InkHost, ink: RecognitionInk, container: HTMLElement, options?: FormulaPreviewOptions): FormulaPreviewHandle;
