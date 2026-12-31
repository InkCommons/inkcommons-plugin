import { editDrawingResult } from '@inkcommons/core/editor/host';
import type { CreateResult, EditResult, FlattenResult, FormulaReadResult, FormulaStrokeSelection, InkContext, InkHost, RemoveResult } from './host';
import { type FormulaRuntime } from './formula/loader';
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
    /** Instantiates the verified maths module; for host integration tests. Production uses the InkCommons Recognition glue. */
    formulaRuntime?: FormulaRuntime;
}
export interface FormulaReadOptions extends OperationOptions {
    /**
     * Trace ordinals of the formula, in writing order. Default: every trace of the drawing. A stored
     * region with exactly these traces is reopened without loading the model. The returned session
     * lives until it is closed, this signal aborts or the plugin is disposed.
     */
    strokes?: readonly number[];
    /**
     * The `revision` that `selectFormulaStrokes` returned with `strokes`. When given, the reading is
     * refused as `stale` if those traces changed since the selection (their text or channels, or
     * other traces at these ordinals). Without it, the strokes are read as they are now.
     */
    revision?: string;
    /** Integer from 1 to 16. Default 5. */
    maxCandidates?: number;
}
export interface FormulaSelectOptions extends OperationOptions {
    /** Trace ordinals selected at first, for instance the previous selection. */
    strokes?: readonly number[];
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
    /** Read handwritten maths locally. `unsupported` without the host's optional formula capability. */
    readFormula(context: InkContext, occurrenceToken: unknown, options?: FormulaReadOptions): Promise<FormulaReadResult>;
    /**
     * Let the writer choose the strokes of a formula in `container`, with a loop, a click or the
     * keyboard. Pass the result to `readFormula` as `strokes`. Nothing is read or written but the
     * drawing; the view is removed when the writer confirms or cancels, or the signal aborts.
     */
    selectFormulaStrokes(container: HTMLElement, context: InkContext, occurrenceToken: unknown, options?: FormulaSelectOptions): Promise<FormulaStrokeSelection>;
    dispose(): void;
}
/** A plugin instance owns its operations; it never owns the host's vault or note editor. */
export declare function createInkCommonsPlugin(host: InkHost, options?: PluginOptions): InkCommonsPlugin;
export {};
