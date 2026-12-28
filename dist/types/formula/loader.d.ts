import type { RecognitionInk } from '@inkcommons/core';
import type { CallOptions } from '../host';
import { type FormulaArtifact, type FormulaModel } from './model';
/** A loaded maths reader. Recognition runs locally; ink is never passed to the host. */
export interface FormulaReader {
    recognize(strokes: RecognitionInk, options: {
        maxCandidates?: number;
        signal?: AbortSignal;
    }): Promise<unknown>;
}
export interface FormulaReaderFiles {
    pairs: Uint8Array;
    pairsAlphabet: Uint8Array;
    context: Uint8Array;
    contextAlphabet: Uint8Array;
    model: {
        id: string;
        version: string;
    };
    prior?: Uint8Array;
    priorWeight?: number;
}
/** Instantiates verified bytes. The default uses the InkCommons Recognition maths module glue. */
export type FormulaRuntime = (module: Uint8Array, files: FormulaReaderFiles) => Promise<FormulaReader>;
export type FormulaLoad = {
    status: 'ready';
    reader: FormulaReader;
} | {
    status: 'cancelled';
}
/** Drawing is unaffected. `missing`: the host has no copy (offline, not downloaded or refused); `digest`: wrong bytes; `module`: instantiation failed. */
 | {
    status: 'unavailable';
    reason: 'missing' | 'digest' | 'module';
    artifact?: string;
    message?: string;
};
export type ArtifactReader = (artifact: FormulaArtifact, options: CallOptions) => Promise<Uint8Array | ArrayBuffer | null>;
/**
 * Read every artifact of `model` through the host, check its size and SHA-256 and instantiate the
 * reader. A copy that does not match is never used. Nothing here touches ink or the network.
 */
export declare function loadFormulaReader(read: ArtifactReader, model: FormulaModel, options: {
    signal: AbortSignal;
    prior?: boolean;
    runtime?: FormulaRuntime;
}): Promise<FormulaLoad>;
