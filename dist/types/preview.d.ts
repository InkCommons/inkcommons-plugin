import type { EditResult, InkContext, InkHost, RemoveResult } from './host';
export interface PreviewOptions {
    signal?: AbortSignal;
    crop?: boolean;
    padding?: number;
    icon?: (element: HTMLElement, name: string) => void;
    onResult?: (result: EditResult | RemoveResult) => void;
}
interface PreviewInternalOptions extends PreviewOptions {
    edit?: (signal: AbortSignal) => Promise<EditResult>;
    remove?: (deleteAttachment: boolean, signal: AbortSignal) => Promise<RemoveResult>;
}
export interface PreviewHandle {
    readonly ready: Promise<{
        status: 'ready' | 'cancelled' | 'unsupported' | 'failed';
        message?: string;
    }>;
    dispose(): void;
}
/** Read-only rendering; file and note writes are performed only by plugin commands. */
export declare function mountPreview(host: InkHost, container: HTMLElement, context: InkContext, occurrence: unknown, options?: PreviewInternalOptions): PreviewHandle;
export {};
