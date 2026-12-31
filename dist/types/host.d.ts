import type { EditorStorage, MermaidRenderer } from '@inkcommons/core/editor/host';
import type { EditedFormula, FormulaHandoff, FormulaRejection } from '@inkcommons/core';
import type { FormulaArtifact, FormulaModel } from './formula/model';
import type { FormulaSession } from './formula/session';
/** All opaque values belong to the host and are returned without inspection or copying. */
export interface InkContext {
    readonly vaultId: string;
    readonly epoch: unknown;
    readonly noteId: string;
    readonly noteRevision: unknown;
    readonly selectionToken: unknown;
}
export type InkFormat = 'inkml' | 'svg';
export interface Attachment {
    readonly id: string;
    /** Vault-relative path, not URL-encoded. The host chooses how to represent links. */
    readonly path: string;
    readonly revision: unknown;
    readonly format: InkFormat;
}
export type DefiniteFailure = {
    status: 'cancelled' | 'conflict' | 'failed';
    message?: string;
};
/** unknown means an operation may have committed; never automatically retry it. */
export type UnknownOutcome = {
    status: 'unknown';
    attachment?: Attachment;
    path?: string;
    message?: string;
};
export type Validation = {
    status: 'valid';
} | DefiniteFailure;
export type AttachmentWrite = {
    status: 'created';
    attachment: Attachment;
} | DefiniteFailure | UnknownOutcome;
export type ReferenceWrite = {
    status: 'inserted';
    occurrenceToken: unknown;
} | DefiniteFailure | UnknownOutcome;
export type ReadResult = {
    status: 'read';
    attachment: Attachment;
    content: string;
} | DefiniteFailure;
export type Replacement = {
    status: 'saved';
    attachment: Attachment;
} | {
    status: 'unlinked';
    attachment: Attachment;
    reason: 'cancelled' | 'conflict' | 'failed';
} | DefiniteFailure | UnknownOutcome;
export type Removal = {
    status: 'removed';
} | DefiniteFailure | UnknownOutcome;
export type Trash = {
    status: 'trashed';
} | DefiniteFailure | UnknownOutcome;
export interface CallOptions {
    signal: AbortSignal;
}
/**
 * The host owns storage, note transactions, permissions, confirmation and editor placement.
 * Mutation failures and cancellation are definitive only when the host can prove no commit.
 * Otherwise it must return unknown. Throwing during a mutation is treated as unknown.
 */
export interface InkHost {
    /** Optional per-host persistence for pressure preferences and remembered signatures. */
    editorStorage?: EditorStorage;
    /** Optional isolated local renderer; never receives vault or note capabilities. */
    renderMermaid?: MermaidRenderer;
    /** Optional local formula reading. Without it the plugin offers no formula command. */
    formula?: FormulaHost;
    /** Deliver command outcomes, including late unlinked or unknown results, to the user. */
    reportResult(result: EditResult | RemoveResult): void;
    editorContainer(context: InkContext): HTMLElement;
    /** Does not consume the selection token. The host validates vault, epoch, note and revision. */
    validateContext(context: InkContext, options: CallOptions): Promise<Validation>;
    createAttachmentConditionally?(context: InkContext, input: {
        content: string;
        format: InkFormat;
    }, options: CallOptions): Promise<AttachmentWrite>;
    /** The host alone interprets and consumes selectionToken and inserts an undoable reference. */
    insertReferenceConditionally?(context: InkContext, input: {
        attachment: Attachment;
        selectionToken: unknown;
    }, options: CallOptions): Promise<ReferenceWrite>;
    /** Insert full InkML as an undoable note block; no attachment is created. */
    insertInlineInkConditionally?(context: InkContext, input: {
        content: string;
        selectionToken: unknown;
    }, options: CallOptions): Promise<ReferenceWrite>;
    readAttachment?(context: InkContext, occurrenceToken: unknown, options: CallOptions): Promise<ReadResult>;
    /** CAS on note/occurrence and attachment revision; format changes must keep the original. */
    replaceAttachmentConditionally?(context: InkContext, input: {
        occurrenceToken: unknown;
        attachment: Attachment;
        content: string;
        format: InkFormat;
    }, options: CallOptions): Promise<Replacement>;
    /** CAS on the exact note occurrence; removing the reference never deletes its file. */
    removeReferenceConditionally?(context: InkContext, input: {
        occurrenceToken: unknown;
        attachment: Attachment;
    }, options: CallOptions): Promise<Removal>;
    /** CAS on attachment identity and revision; host implements the user's trash policy. */
    trashAttachmentConditionally?(context: InkContext, attachment: Attachment, options: CallOptions): Promise<Trash>;
    insertCopyReferenceConditionally?(context: InkContext, input: {
        occurrenceToken: unknown;
        attachment: Attachment;
    }, options: CallOptions): Promise<ReferenceWrite>;
    confirm?(context: InkContext, request: {
        kind: 'delete-attachment' | 'flatten-overwrite';
        attachment: Attachment;
    }, options: CallOptions): Promise<boolean>;
}
export type CreateResult = {
    status: 'created';
    attachment: Attachment;
    occurrenceToken: unknown;
} | {
    status: 'created-inline';
    occurrenceToken: unknown;
} | {
    status: 'unsupported';
    format?: InkFormat;
    draft?: string;
} | {
    status: 'unlinked';
    attachment: Attachment;
    reason: 'cancelled' | 'conflict' | 'failed';
} | {
    status: 'unknown';
    operation: 'create' | 'insert' | 'insert-inline';
    attachment?: Attachment;
    path?: string;
    message?: string;
} | DefiniteFailure | {
    status: 'unchanged' | 'emptied';
};
export type EditResult = {
    status: 'saved';
    attachment: Attachment;
} | {
    status: 'unlinked';
    attachment: Attachment;
    reason: 'cancelled' | 'conflict' | 'failed';
} | DefiniteFailure | {
    status: 'unchanged' | 'emptied' | 'unsupported';
} | {
    status: 'unknown';
    operation: 'replace';
    attachment?: Attachment;
    path?: string;
    message?: string;
};
export type RemoveResult = {
    status: 'removed';
    attachment: 'kept' | 'trashed';
    reason?: 'cancelled' | 'conflict' | 'failed';
} | {
    status: 'unknown';
    operation: 'remove' | 'trash';
    attachment: Attachment;
    path?: string;
    message?: string;
} | DefiniteFailure | {
    status: 'unsupported';
};
export type FlattenResult = CreateResult | EditResult;
/**
 * Optional local formula reading and equation editing. The host chooses the model as an explicit
 * opt-in and supplies its files; it keeps its renderer, equation editor and note transactions.
 * No method receives ink samples.
 */
export interface FormulaHost {
    /** The pinned reader, for instance MATH_PREVIEW_M8_17B. Never chosen by the plugin. */
    readonly model: FormulaModel;
    /** Rescore with the model's LaTeX prior. Default true. */
    readonly prior?: boolean;
    /** Vocabularies the host renders and edits. Default: every vocabulary Core knows. */
    readonly vocabularies?: readonly string[];
    /** Bytes of a pinned file from the host's store, or null when it has none (offline or not downloaded). The plugin checks the digest. */
    readArtifact(artifact: FormulaArtifact, options: CallOptions): Promise<Uint8Array | ArrayBuffer | null>;
    /**
     * Render LaTeX (and MathML when available, corrected readings included) in `document`, the window
     * that shows the preview. Without it, the preview shows the LaTeX. A rendering that keeps the
     * `data-symbol` attributes of the MathML opts in to linking: hovering or clicking a rendered
     * symbol highlights its strokes, and the symbol pointed at in the ink gets the
     * `inkcommons-formula-linked` class.
     */
    renderFormula?(input: {
        latex: string;
        mathml?: string;
        document: Document;
    }, options: CallOptions): Promise<FormulaRendering>;
    /** Open the host equation editor on a hand-off. Dismissing it, or losing focus without confirming, is `cancelled`. */
    editFormula?(context: InkContext, handoff: FormulaHandoff, options: CallOptions): Promise<{
        status: 'confirmed';
        latex: string;
    } | {
        status: 'cancelled';
    }>;
    /** Whether two LaTeX strings have the same layout. Default: exact equality. */
    sameLayout?(handedOff: string, returned: string): boolean;
    /** Insert an accepted equation in one undoable note transaction. CAS on note revision, occurrence and the attachment revision read when the formula was read. */
    insertFormulaConditionally?(context: InkContext, input: {
        occurrenceToken: unknown;
        attachment: Attachment;
        formula: EditedFormula;
    }, options: CallOptions): Promise<FormulaInsertion>;
    /** Outcomes of preview actions, including late `unknown` results. */
    reportResult?(result: FormulaEditResult): void;
}
export type FormulaRendering = {
    status: 'rendered';
    element: Element;
} | {
    status: 'failed';
    message?: string;
};
export type FormulaInsertion = {
    status: 'inserted';
} | DefiniteFailure | UnknownOutcome;
export type FormulaUnavailable = {
    status: 'unavailable';
    reason: 'missing' | 'digest' | 'module';
    artifact?: string;
    message?: string;
};
/**
 * `unsupported` reasons: `capability` (no formula or read capability), `format` (not InkML),
 * `vocabulary` (a stored or new reading in a vocabulary the host does not support, kept as it is),
 * `annotation` (a later or malformed maths annotation, never rewritten), `strokes` (not a set of
 * traces of this drawing, or overlapping another region), `layout` (no candidate).
 */
export type FormulaReadResult = {
    status: 'ready';
    session: FormulaSession;
} | {
    status: 'unsupported';
    reason: 'capability' | 'format' | 'vocabulary' | 'annotation' | 'strokes' | 'layout';
}
/** The traces given with a selection `revision` changed since the selection: choose the strokes again. */
 | {
    status: 'stale';
    reason: 'selection';
} | FormulaUnavailable | DefiniteFailure;
/**
 * Strokes the writer chose with `selectFormulaStrokes`, to pass to `readFormula` as `strokes`
 * with `revision`, an opaque string that lets `readFormula` refuse them once those traces changed.
 * `unsupported` reasons are those of `readFormula`.
 */
export type FormulaStrokeSelection = {
    status: 'selected';
    strokes: readonly number[];
    revision: string;
} | {
    status: 'unsupported';
    reason: 'capability' | 'format' | 'annotation';
} | DefiniteFailure;
/**
 * `stale`: the reading no longer matches the note, the drawing or the session and was dropped
 * without inserting anything. `unknown`: the insertion may have committed; it is never retried.
 */
export type FormulaEditResult = {
    status: 'inserted';
    formula: EditedFormula;
} | {
    status: 'stale';
    reason: FormulaRejection;
} | {
    status: 'unknown';
    operation: 'insert-formula';
    formula: EditedFormula;
    path?: string;
    message?: string;
} | DefiniteFailure | {
    status: 'unsupported';
};
