import { editDrawingResult } from '@inkcommons/core/editor/host';
import type { CreateResult, EditResult, FlattenResult, InkContext, InkHost, RemoveResult } from './host';
import { type PreviewHandle, type PreviewOptions } from './preview';
type DrawingEditResult = Awaited<ReturnType<typeof editDrawingResult>>;
type HostDrawOptions = NonNullable<Parameters<typeof editDrawingResult>[2]>;
export interface EditorAdapter {
    edit(container: HTMLElement, source: string, options: HostDrawOptions): Promise<DrawingEditResult>;
    create?(container: HTMLElement, source: string, options: HostDrawOptions): Promise<DrawingEditResult>;
}
export interface PluginOptions {
    /** Optional editor injection for host integration tests; production defaults to InkCommons Editor. */
    editor?: EditorAdapter;
    gridVisible?: boolean;
    gridSpacing?: number;
}
export interface OperationOptions {
    signal?: AbortSignal;
}
export interface CreateOptions extends OperationOptions {
    storage?: 'attachment' | 'inline';
}
export interface InkCommonsPlugin {
    create(context: InkContext, options?: CreateOptions): Promise<CreateResult>;
    edit(context: InkContext, occurrenceToken: unknown, options?: OperationOptions): Promise<EditResult>;
    remove(context: InkContext, occurrenceToken: unknown, options: OperationOptions & {
        deleteAttachment: boolean;
    }): Promise<RemoveResult>;
    flatten(context: InkContext, occurrenceToken: unknown, options: OperationOptions & {
        mode: 'copy' | 'overwrite';
    }): Promise<FlattenResult>;
    mountPreview(container: HTMLElement, context: InkContext, occurrenceToken: unknown, options?: PreviewOptions): PreviewHandle;
    dispose(): void;
}
/** A plugin instance owns its operations; it never owns the host's vault or note editor. */
export declare function createInkCommonsPlugin(host: InkHost, options?: PluginOptions): InkCommonsPlugin;
export {};
