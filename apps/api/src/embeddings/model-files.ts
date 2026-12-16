/**
 * The one embedding model the application supports: multilingual-e5-small
 * (384 dimensions, English and German among about 100 languages), 8-bit
 * quantized ONNX. Files are fetched from a fixed revision and each file is
 * verified against a pinned SHA-256 before use; nothing here comes from user
 * input. The model's own README sets the `query: ` and `passage: ` prefixes.
 */
export const EMBEDDER_REF = 'multilingual-e5-small';
export const MODEL_VERSION = 'q8-761b726';
export const EMBEDDING_DIMENSIONS = 384;
/**
 * Cosine similarity below which a passage is not offered as a meaning match.
 * Measured on the synthetic bilingual set: queries with no relevant passage
 * reach at most 0.80, queries with one reach at least 0.81 at the top. This is
 * specific to this model; re-measure when the model changes.
 */
export const MIN_SIMILARITY = 0.8;

const REVISION = '761b726dd34fb83930e26aab4e9ac3899aa1fa78';
const BASE_URL = `https://huggingface.co/Xenova/multilingual-e5-small/resolve/${REVISION}`;

export interface ModelFile {
  /** Path relative to the model directory (also the path in the source repository). */
  path: string;
  url: string;
  sha256: string;
  sizeBytes: number;
}

function file(path: string, sha256: string, sizeBytes: number): ModelFile {
  return { path, url: `${BASE_URL}/${path}`, sha256, sizeBytes };
}

export const MODEL_FILES: readonly ModelFile[] = [
  file('config.json', 'cb99455288675345e1a4f411438d5d0adbba5fbd3a67ea4fb03c015433b996c1', 658),
  file(
    'tokenizer.json',
    '0b44a9d7b51c3c62626640cda0e2c2f70fdacdc25bbbd68038369d14ebdf4c39',
    17_082_730,
  ),
  file(
    'tokenizer_config.json',
    'a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b',
    443,
  ),
  file(
    'special_tokens_map.json',
    'd05497f1da52c5e09554c0cd874037a083e1dc1b9cfd48034d1c717f1afc07a7',
    167,
  ),
  file(
    'onnx/model_quantized.onnx',
    'f80102d3f2a1229f387d3c81909990d8945513e347b0eab049f7de3c6f98c193',
    118_308_185,
  ),
];

export const MODEL_TOTAL_BYTES = MODEL_FILES.reduce((sum, f) => sum + f.sizeBytes, 0);
