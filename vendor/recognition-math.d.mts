// Types of the subset of recognition-math.mjs the plugin uses (InkCommons Recognition
// crates/wasm/js/math.d.mts at f95f00a, MIT).
export interface MathModelFiles {
  pairs: Uint8Array;
  pairsAlphabet: Uint8Array;
  context: Uint8Array;
  contextAlphabet: Uint8Array;
  model?: { id: string; version: string };
  prior?: Uint8Array;
  priorWeight?: number;
}
export interface MathRecognizer {
  recognize(strokes: readonly (readonly { x: number; y: number; t?: number; pressure?: number }[])[], options?: { maxCandidates?: number; signal?: AbortSignal }): Promise<unknown>;
}
export function createMathRecognizer(wasm: BufferSource | WebAssembly.Module, files: MathModelFiles): Promise<MathRecognizer>;
