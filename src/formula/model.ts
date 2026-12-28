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
  readonly model: { readonly id: string; readonly version: string };
  /** The only vocabulary this reader writes. */
  readonly vocabulary: string;
  readonly card: string;
  readonly module: FormulaArtifact;
  readonly pairs: FormulaArtifact;
  readonly pairsAlphabet: FormulaArtifact;
  readonly context: FormulaArtifact;
  readonly contextAlphabet: FormulaArtifact;
  readonly prior?: { readonly artifact: FormulaArtifact; readonly weight: number };
}

const hub = 'https://huggingface.co/InkCommons/inkcommons-recognition-preview/resolve/56804514768d5feb3caf48ef6794565599086eb6/math/';
const file = (name: FormulaArtifact['name'], path: string, sha256: string, bytes: number, base = hub): FormulaArtifact =>
  Object.freeze({ name, path, url: base + path, sha256, bytes });

/**
 * The M8.17b maths preview (tag `m8.17b-math-preview`), as the recognition demo loads it: the
 * classic maths module the site serves (built by its `rebuild.sh` from InkCommons Recognition
 * 9e6a863), the pair and context models with their alphabets, and the M8.11c LaTeX prior at
 * weight 0.25. It reads vocabulary v1 only. Experimental: never enabled by default.
 */
export const MATH_PREVIEW_M8_17B: FormulaModel = Object.freeze({
  id: 'm8.17b-math-preview',
  experimental: true,
  model: Object.freeze({ id: 'inkcommons-math-stroke-model', version: 'm8.17b-2026-12-26' }),
  vocabulary: 'inkcommons-math/1',
  card: 'https://github.com/InkCommons/inkcommons-recognition/blob/main/docs/models/m8.17b-math-preview.md',
  module: file('module', 'math.wasm', 'f46a91cb44a42608f98d8694cf03108147d6ab27faf5c9eb95bb9a668124875b', 776_082, 'https://inkcommons.github.io/recognition/demo/'),
  pairs: file('pairs', 'pairs.safetensors', '31b73ab5d33b2b3c1d23a02c3bd396bc56e9f58e28411df89945ec5f701ce257', 348_888),
  pairsAlphabet: file('pairsAlphabet', 'pairs.alphabet.txt', '548ed5d1cd284e9f3a1cc9ce0e83b2026a62e307a8e77ea069587d5cc4af6fa1', 83),
  context: file('context', 'context.safetensors', '7ee3564db9e4b963fd14c2f403efb5c487a3498e1a11d2d389405f716bfcb004', 500_864),
  contextAlphabet: file('contextAlphabet', 'context.alphabet.txt', '446ad6989706cd0ecbbc0d47a9ec737f2c126b1a075790f787d323490e905dd2', 385),
  prior: Object.freeze({ artifact: file('prior', 'latex-prior.tsv', '8ef33c4a25c53f2e814130323d3a52198dbd597af9a6c2fca18e134bbcac4dd6', 88_565), weight: 0.25 }),
});

/** Every artifact of a model, the prior last when `prior` is true. */
export function formulaArtifacts(model: FormulaModel, prior = true): FormulaArtifact[] {
  const files = [model.module, model.pairs, model.pairsAlphabet, model.context, model.contextAlphabet];
  return prior && model.prior ? [...files, model.prior.artifact] : files;
}
