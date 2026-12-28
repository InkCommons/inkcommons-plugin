import type { RecognitionInk } from '@inkcommons/core';
import type { CallOptions } from '../host';
import { formulaArtifacts, type FormulaArtifact, type FormulaModel } from './model';

/** A loaded maths reader. Recognition runs locally; ink is never passed to the host. */
export interface FormulaReader {
  recognize(strokes: RecognitionInk, options: { maxCandidates?: number; signal?: AbortSignal }): Promise<unknown>;
}
export interface FormulaReaderFiles {
  pairs: Uint8Array; pairsAlphabet: Uint8Array; context: Uint8Array; contextAlphabet: Uint8Array;
  model: { id: string; version: string };
  prior?: Uint8Array; priorWeight?: number;
}
/** Instantiates verified bytes. The default uses the InkCommons Recognition maths module glue. */
export type FormulaRuntime = (module: Uint8Array, files: FormulaReaderFiles) => Promise<FormulaReader>;

export type FormulaLoad =
  | { status: 'ready'; reader: FormulaReader }
  | { status: 'cancelled' }
  /** Drawing is unaffected. `missing`: the host has no copy (offline, not downloaded or refused); `digest`: wrong bytes; `module`: instantiation failed. */
  | { status: 'unavailable'; reason: 'missing' | 'digest' | 'module'; artifact?: string; message?: string };

export type ArtifactReader = (artifact: FormulaArtifact, options: CallOptions) => Promise<Uint8Array | ArrayBuffer | null>;

const defaultRuntime: FormulaRuntime = async (module, files) => {
  // Evaluated on first use only.
  const { createMathRecognizer } = await import('../../vendor/recognition-math.mjs');
  return createMathRecognizer(module, files);
};

async function sha256(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const subtle = globalThis.crypto?.subtle;
  if (!subtle) throw new Error('SHA-256 is not available in this window.');
  const digest = new Uint8Array(await subtle.digest('SHA-256', bytes));
  return Array.from(digest, b => b.toString(16).padStart(2, '0')).join('');
}

const message = (error: unknown) => error instanceof Error ? error.message : String(error);

/**
 * Read every artifact of `model` through the host, check its size and SHA-256 and instantiate the
 * reader. A copy that does not match is never used. Nothing here touches ink or the network.
 */
export async function loadFormulaReader(read: ArtifactReader, model: FormulaModel, options: { signal: AbortSignal; prior?: boolean; runtime?: FormulaRuntime }): Promise<FormulaLoad> {
  const { signal } = options;
  const usePrior = options.prior ?? true;
  const bytes = new Map<FormulaArtifact['name'], Uint8Array>();
  for (const artifact of formulaArtifacts(model, usePrior)) {
    if (signal.aborted) return { status: 'cancelled' };
    let data: Uint8Array | ArrayBuffer | null;
    try { data = await read(artifact, { signal }); }
    catch (error) { return signal.aborted ? { status: 'cancelled' } : { status: 'unavailable', reason: 'missing', artifact: artifact.path, message: message(error) }; }
    if (signal.aborted) return { status: 'cancelled' };
    if (data === null || data === undefined) return { status: 'unavailable', reason: 'missing', artifact: artifact.path };
    // Tested by shape, as the bytes may come from another window. Keep a private copy: the host
    // cannot change the bytes after they are checked.
    const view = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : Object.prototype.toString.call(data) === '[object ArrayBuffer]' ? new Uint8Array(data as ArrayBuffer) : null;
    if (!view) return { status: 'unavailable', reason: 'missing', artifact: artifact.path, message: 'Expected bytes.' };
    const copy = new Uint8Array(view.byteLength);
    copy.set(view);
    let digest: string;
    try { digest = await sha256(copy); }
    catch (error) { return { status: 'unavailable', reason: 'digest', artifact: artifact.path, message: message(error) }; }
    if (copy.byteLength !== artifact.bytes || digest !== artifact.sha256) {
      return { status: 'unavailable', reason: 'digest', artifact: artifact.path, message: `${artifact.path} does not match its pinned SHA-256 digest.` };
    }
    bytes.set(artifact.name, copy);
  }
  if (signal.aborted) return { status: 'cancelled' };
  try {
    const reader = await (options.runtime ?? defaultRuntime)(bytes.get('module')!, {
      pairs: bytes.get('pairs')!, pairsAlphabet: bytes.get('pairsAlphabet')!,
      context: bytes.get('context')!, contextAlphabet: bytes.get('contextAlphabet')!,
      model: { id: model.model.id, version: model.model.version },
      ...(usePrior && model.prior ? { prior: bytes.get('prior')!, priorWeight: model.prior.weight } : {}),
    });
    return signal.aborted ? { status: 'cancelled' } : { status: 'ready', reader };
  } catch (error) {
    return signal.aborted ? { status: 'cancelled' } : { status: 'unavailable', reason: 'module', message: message(error) };
  }
}
