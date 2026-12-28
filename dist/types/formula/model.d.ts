/** One file the maths reader needs. The plugin checks its size and SHA-256 before use. */
export interface FormulaArtifact {
    readonly name: 'module' | 'pairs' | 'pairsAlphabet' | 'context' | 'contextAlphabet' | 'prior';
    /** File name inside the model folder. */
    readonly path: string;
    /** Where a host may download the file with the writer's consent. The plugin never fetches it. */
    readonly url: string;
    readonly sha256: string;
    readonly bytes: number;
}
/** A pinned maths reader: the WebAssembly module, matching model heads and alphabets, and an optional prior. */
export interface FormulaModel {
    /** Release tag of the model files. */
    readonly id: string;
    /** Research previews are never enabled by the plugin; a host offers them as an explicit opt-in. */
    readonly experimental: boolean;
    /** Written to every result. */
    readonly model: {
        readonly id: string;
        readonly version: string;
    };
    /** The only vocabulary this reader writes. */
    readonly vocabulary: string;
    readonly card: string;
    readonly module: FormulaArtifact;
    readonly pairs: FormulaArtifact;
    readonly pairsAlphabet: FormulaArtifact;
    readonly context: FormulaArtifact;
    readonly contextAlphabet: FormulaArtifact;
    readonly prior?: {
        readonly artifact: FormulaArtifact;
        readonly weight: number;
    };
}
/**
 * The M8.17b maths preview (tag `m8.17b-math-preview`), as the recognition demo loads it: the
 * classic maths module the site serves (built by its `rebuild.sh` from InkCommons Recognition
 * 9e6a863), the pair and context models with their alphabets, and the M8.11c LaTeX prior at
 * weight 0.25. It reads vocabulary v1 only. Experimental: never enabled by default.
 */
export declare const MATH_PREVIEW_M8_17B: FormulaModel;
/** Every artifact of a model, the prior last when `prior` is true. */
export declare function formulaArtifacts(model: FormulaModel, prior?: boolean): FormulaArtifact[];
