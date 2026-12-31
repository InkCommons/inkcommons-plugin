import { type FormulaHandoffs, type MathAlternative, type MathResult, type RecognitionInk } from '@inkcommons/core';
import type { Attachment, CallOptions, DefiniteFailure, FormulaEditResult, InkContext, InkHost, ReadResult } from '../host';
import { type FormulaPreviewHandle, type FormulaPreviewOptions } from './preview';
export interface FormulaInk {
    readonly trace: number;
    readonly start: number;
    readonly end: number;
}
export interface FormulaReadingSymbol {
    readonly index: number;
    /** The label shown, corrected or not. */
    readonly label: string;
    /** The recogniser's label. */
    readonly original: string;
    readonly score: number;
    readonly alternatives: readonly MathAlternative[];
    /** Document trace ordinals and point ranges. */
    readonly ink: readonly FormulaInk[];
    readonly corrected: boolean;
}
export interface FormulaReading {
    readonly candidate: number;
    readonly candidates: number;
    readonly latex: string;
    /**
     * Presentation MathML with `data-symbol` attributes: the recogniser's for an uncorrected
     * candidate, rebuilt as the recogniser writes it after a correction. Absent when the candidate's
     * own MathML does not rebuild from its graph, or when the corrected symbols would no longer be
     * numbered in reading order.
     */
    readonly mathml?: string;
    readonly corrected: boolean;
    readonly symbols: readonly FormulaReadingSymbol[];
    /** Ink of the region that no symbol explains. Keep it visible. */
    readonly unassigned: readonly FormulaInk[];
}
/**
 * `label`: not a label of the result's vocabulary, or not a symbol of the candidate.
 * `layout`: the corrected graph is not a valid layout. `unavailable`: this candidate's graph does
 * not rebuild to its own LaTeX, so a corrected LaTeX cannot be trusted. `closed`: the session ended.
 */
export type FormulaChange = {
    status: 'changed';
    reading: FormulaReading;
} | {
    status: 'invalid';
    reason: 'label' | 'layout' | 'unavailable' | 'closed';
};
export interface FormulaSession {
    /** Trace ordinals of the region, in recogniser input order. */
    readonly strokes: readonly number[];
    /** The complete snapshot, every candidate and alternative included. Never changed. */
    readonly result: MathResult;
    /** `stored`: read from the drawing's maths annotation; `recognized`: read now, kept in memory only. */
    readonly origin: 'stored' | 'recognized';
    readonly closed: boolean;
    reading(): FormulaReading;
    select(candidate: number): FormulaChange;
    /** Replace the label of one symbol of the selected candidate, or restore it with its original label. */
    correct(symbol: number, label: string): FormulaChange;
    /** Undo the last selection or correction. */
    undo(): FormulaChange | null;
    /** Hand the current reading to the host equation editor and insert the confirmed equation once. */
    edit(options?: {
        signal?: AbortSignal;
    }): Promise<FormulaEditResult>;
    mount(container: HTMLElement, options?: FormulaPreviewOptions): FormulaPreviewHandle;
    /** Cancel any open hand-off and drop the reading. */
    close(): void;
    /** Notified after every change and when the session closes. */
    subscribe(listener: () => void): () => void;
}
export interface SessionDeps {
    host: InkHost;
    context: InkContext;
    occurrence: unknown;
    attachment: Attachment;
    source: string;
    strokes: readonly number[];
    result: MathResult;
    origin: 'stored' | 'recognized';
    ink: RecognitionInk;
    handoffs: FormulaHandoffs;
    /** Stable key of vault, note, occurrence and attachment. */
    document(attachment: Attachment): string;
    /** Changes on every ink edit of this occurrence known to the plugin. */
    revision(): string;
    /** Record a change of the drawing seen when it is read again. */
    changed(): void;
    validate(call: CallOptions): Promise<DefiniteFailure | null>;
    read(call: CallOptions): Promise<ReadResult | DefiniteFailure | {
        status: 'unsupported';
    }>;
    acquire(signal?: AbortSignal): {
        signal: AbortSignal;
        done(): void;
    };
    /** The session's lifetime: aborted on navigation, plugin disposal or by the host. */
    signal: AbortSignal;
    onClose(): void;
}
export declare function createFormulaSession(deps: SessionDeps): FormulaSession;
