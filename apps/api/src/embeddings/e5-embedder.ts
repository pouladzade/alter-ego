import { EMBEDDING_DIMENSIONS } from './model-files';

/** Turns text into normalised vectors. Tests inject a fake. */
export interface Embedder {
  embedPassages(texts: string[]): Promise<Float32Array[]>;
  embedQuery(text: string): Promise<Float32Array>;
}

type Extractor = (
  input: string | string[],
  options: { pooling: 'mean'; normalize: boolean },
) => Promise<{ data: Float32Array | number[]; dims: number[] }>;

/**
 * multilingual-e5 through transformers.js, fully offline: the library only
 * reads the verified local model directory and may not reach the network.
 */
export async function loadE5Embedder(modelRoot: string, modelName: string): Promise<Embedder> {
  const { pipeline, env } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  env.localModelPath = modelRoot;
  const extractor = (await pipeline('feature-extraction', modelName, {
    dtype: 'q8',
  })) as unknown as Extractor;

  async function run(inputs: string[]): Promise<Float32Array[]> {
    const out = await extractor(inputs, { pooling: 'mean', normalize: true });
    const data = Float32Array.from(out.data);
    const rows = out.dims[0] ?? inputs.length;
    return Array.from({ length: rows }, (_, i) =>
      data.slice(i * EMBEDDING_DIMENSIONS, (i + 1) * EMBEDDING_DIMENSIONS),
    );
  }

  return {
    embedPassages: (texts) => run(texts.map((t) => `passage: ${t}`)),
    embedQuery: async (text) => (await run([`query: ${text}`]))[0] ?? new Float32Array(),
  };
}
