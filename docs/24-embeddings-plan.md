# Embeddings plan

Status: implemented (phases 1 to 5, 2026-12-16). This closes the "Embedder choice"
gate in [12](12-roadmap-validation.md) and replaces the "proposed" vector search
in [05](05-documents-retrieval.md). Until the owner downloads the model in
Settings, the health panel reports embeddings as unavailable and keyword search
(FTS5) is the only retrieval; it keeps working either way.

## What exists

- `passage_embedding` table (migration 002) with `embedder_ref` and `model_version`
  pinned per row, invalidated when a vault file is deleted.
- `sqlite-vec` installed and verified by a round trip; it is loaded only by the health
  check, not by search.
- `VectorSearchAdapter` interface in `packages/storage/src/vector/` with an
  `UnavailableVectorSearchAdapter` that reports the gate honestly.
- `RetrievalService.search` is FTS only; results carry citations and pass the
  authorization layer.

## Principles

1. **Local only.** Passage text never leaves the laptop to be embedded. No cloud
   embedding service, no per-query cost.
2. **Rebuildable.** Embeddings are a derived projection. They can be deleted and
   rebuilt from passages at any time; rows record embedder and model version, and a
   model change creates a new generation instead of mixing vectors.
3. **Honest availability.** Until the model is present and verified, the capability
   stays "unavailable" with the reason. No fake vectors, no silent fallback that
   pretends to be semantic.
4. **Same safety as keyword search.** Hits are filtered by the authorization layer
   and carry source citations. Models and agents never get an unrestricted search
   surface.

## Recommended model

Documents and queries are mixed English and German, so the embedder must be
multilingual. Recommendation: **`multilingual-e5-small`**, quantized ONNX, 384
dimensions, about 120 MB, run in Node through `@huggingface/transformers` (ONNX
runtime, no Python, no separate server). Queries are prefixed `query: ` and passages
`passage: ` as the model requires. Alternatives if the spike disappoints: a larger
multilingual model (better recall, 3 to 5 times the size and time), or an English-only
small model (`bge-small-en-v1.5`, about 35 MB) if documents turn out English only.

The runtime dependency and the model file are pinned: exact package version in the
lockfile, model file downloaded on demand into the data directory, SHA-256 verified
against a checksum committed in the repository, and loaded only from that path.

## Phases

1. **Spike (gate evidence).** Build a small synthetic bilingual test set (about 40
   passages, 30 queries with known relevant passages, German, English and mixed).
   Measure recall at 5 for FTS only, vector only, and hybrid; embedding time per
   passage and memory use on the laptop. Record the numbers in this document. The
   gate closes if hybrid beats FTS and the time is acceptable.
2. **Embedder adapter.** `Embedder` implementation of `VectorSearchAdapter`
   (batching, normalization, lazy model load, error mapping), model download with
   checksum and progress, environment variable for the model directory. Capability
   becomes available only when the model file verifies.
3. **Indexing.** Ingestion writes `passage_embedding` rows after extraction; a
   backfill job embeds existing passages in small batches, resumable, cancellable,
   throttled so it does not starve the agent runner. Deleted files invalidate their
   rows (already implemented).
4. **Hybrid search.** `RetrievalService.search` runs FTS and a sqlite-vec nearest
   neighbour query, merges them (fusion method chosen from measurements, see the
   spike results), and returns the same
   hit shape with citations. If vectors are unavailable it returns FTS results and
   says so in the response, not silently.
5. **Surface.** The health panel and Settings show model state (missing,
   downloading, ready, indexing n of m) and a "Download model" and "Rebuild
   embeddings" action. The chat agent's document and memory search tools use the
   hybrid search with no change to their authorization.

## Safety

- The model file is downloaded only after the owner confirms in Settings and is
  verified before use; the download URL and checksum are constants, not user input.
- Embedding runs in the API process with bounded batch size. A per-batch timeout is not
  built; a batch of long passages was measured to block the server for about one second.
- Embedding text is never logged; failures log the passage id only.
- Backups include `passage_embedding` or skip it; restore triggers a rebuild if the
  generation or model version differs.

## Spike results (2026-12-16)

Model `Xenova/multilingual-e5-small`, 8-bit quantized ONNX, run with
`@huggingface/transformers` in Node on the owner's laptop (CPU). The set is
synthetic: 36 passages (18 English and German pairs on everyday topics), 44 queries
(36 paraphrases in English and German that share almost no words with the passage,
and 8 exact-term queries such as an identifier or a rare word).
Relevant passages are both languages of the same topic.

| Measure                         | Keyword (FTS5) | Vector   | Hybrid (rank fusion) |
| ------------------------------- | -------------- | -------- | -------------------- |
| Recall at 5, all queries        | 0.31           | **0.93** | 0.78                 |
| Recall at 5, paraphrase queries | 0.18           | **0.93** | 0.75                 |
| Recall at 5, exact-term queries | 0.88           | **0.94** | 0.94                 |

- Cost: about 4 ms to embed one passage, 2.5 ms per query, model load under one
  second when cached (about 55 s the first time, which is the download), 130 MB on
  disk, about 500 MB resident memory.
- Vector search finds the German passage for an English question and the other way
  round; keyword search cannot.
- Hybrid with equal rank weights was worse than vector alone, because keyword
  matches on common words push irrelevant passages into the top five. A 0.3 weight
  on keywords did not change the result on this small set.
- Caveat: 36 passages is too small to tune fusion. The gate result is "vector
  search is clearly worth adopting"; the fusion method is a phase 4 decision to be
  measured on a larger synthetic corpus. Candidates: vector first with keyword hits
  only as extra candidates, or score-based fusion with a keyword score threshold.

Gate decision: the embedder gate closes in favour of `multilingual-e5-small`.

## As built

- Storage: migration 13 adds the `vector` blob to `passage_embedding`;
  `EmbeddingRepository` lists passages without a vector, saves vectors and finds
  the nearest by exact cosine scan (vectors are normalised). Deleted files and
  invalidated passages never appear in results.
- API (`apps/api/src/embeddings/`): `EmbeddingModelStore` downloads five files from
  a fixed model revision into `<data dir>/models/multilingual-e5-small`, checks each
  against a pinned SHA-256 (the large file's hash also equals the publisher's own)
  and only then makes them usable; `EmbeddingService` keeps the state, runs the
  background indexing (batches of 16, a pause between batches, a one-minute check
  for new passages, resumable) and embeds queries. The model library may not use
  the network. Routes: `GET /api/embeddings/status`, `POST /api/embeddings/download`,
  `POST /api/embeddings/rebuild` (owner only).
- Search: `RetrievalService.search` is asynchronous. With vectors it returns the
  ten nearest passages first, then keyword hits not already listed; without them
  it returns keyword hits. The chat agent's `memory_search` tool uses the same path
  and the same authorization.
  Keyword search takes the query as written first; without a hit, any of its words
  counts, best match first, and then the file name.
- Settings: a "Search by meaning" panel (state, progress, download, rebuild) and a
  "Voice input" panel.
- Measured end to end on the real path (a throwaway instance, the real model,
  36 uploaded passages, searched over HTTP): recall at 5 of 0.93 on paraphrase
  queries and 0.94 on exact-term queries, the same as the spike. Indexing 36
  passages took a few seconds.
- Cut-off: meaning matches below cosine similarity 0.80 are dropped. Measured on
  the synthetic set, queries with no relevant passage (seven off-topic ones) top
  out at 0.799 and queries with one score at least 0.808 at the top. Such queries
  now return keyword hits only. The limit is specific to this model.
- Short passages: upload cuts each page into passages of about 250 words (at most 350) with a 40-word overlap, at paragraph, then sentence, then word boundaries
  (`packages/storage/src/extraction/passages.ts`). A one-time, idempotent,
  resumable backfill (`PassageBackfillService`) replaces existing long passages
  the way deletion already invalidates them, so FTS and vectors stay in step.
  Pages and page hashes are unchanged.
- Question words: the keyword path drops question and filler words in English and
  German and searches the remaining words together before its any-word fallback,
  so "What is my notice period?" finds a passage with "notice period".
- Not done: tuning the keyword and vector mix on a larger real corpus; the
  synthetic set cannot show how the mix behaves on the owner's documents.

## Next (from the review of 2026-12-17)

1. Short passages of about 200 to 400 tokens, then measure again. **Done
   (2026-12-18):** pages are cut into short passages on upload and existing long
   passages are backfilled; the follow-up measurement on real documents is still
   open.
2. Search facts, messages, and events too ([03](03-memory-knowledge-graph.md)).
3. Turn plain questions into usable keyword queries: today "What is my notice period?" finds
   nothing by keyword while "notice period" does. **Done (2026-12-18):** question and
   filler words are dropped and the remaining words are searched together.
4. `sqlite-vec` from about 20,000 passages.
5. Compare larger models only with the clone test ([12](12-roadmap-validation.md)).

## Decisions for the owner

1. Approved 2026-12-16: a one-time model download of about 130 MB into the data
   directory.
2. Approved 2026-12-16: multilingual (English and German) is the requirement.

## Task breakdown

1. Spike and measurements (phase 1), results appended here.
2. Embedder adapter, model fetch and checksum, capability and health reporting (phase 2).
3. Indexing on ingestion and the backfill job (phase 3).
4. Hybrid search in `RetrievalService` and the assistant tools (phase 4).
5. Settings and health surface (phase 5).
