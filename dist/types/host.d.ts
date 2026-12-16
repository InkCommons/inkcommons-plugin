import type { EditorStorage, MermaidRenderer } from '@inkcommons/core/editor/host';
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
