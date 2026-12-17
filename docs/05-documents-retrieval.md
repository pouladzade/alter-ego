# Documents and retrieval

Specification established 2026-12-12; reviewed 2026-12-17.

**What works today:** upload of PDF and text files up to 20 MB, text extraction, keyword
search, and local search by meaning over documents. **Not built:** text recognition for
scans, index generations, summaries, and search over facts, messages, and events. The
target for the vault, document records, the owner's own folders, and encryption is
[26](26-file-system.md), which wins where the two differ.

## Document store

Today's code calls this store the vault. In the new design the vault is only for secrets
([26](26-file-system.md)).

Original files live in a private store outside source control, under the
installation's state directory. The database never stores file contents, only
references, hashes, and extracted text ([04](04-data-model.md)).

- Files are stored by content hash; names live in the database. Every change creates
  a new `vault_file_version`, so history is stable and the current view is
  always a pointer to the latest version.
- Origin is recorded (`uploaded`, `downloaded`, `generated`) with a source URL
  when known.
- Vault directories and browser profiles are created with restrictive
  permissions and never shared between accounts ([06](06-security-authority.md)).
- Deletion tombstones the file row and invalidates dependent projections;
  physical removal follows the retention policy ([11](11-installation-operations.md)).

## Ingestion pipeline

```mermaid
flowchart TD
    Upload[File arrives] --> Store[Store vault_file_version]
    Store --> Job[ingestion_job: extract]
    Job --> Doc[document + document_page rows]
    Doc --> Pass[passage rows with text hashes]
    Pass --> FTS[FTS5 index]
    Pass --> Embed[passage_embedding rows]
    FTS --> Gen[index_generation watermark]
    Embed --> Gen
    Pass --> Evid[evidence_item links for claims]
```

- Extractors run as scoped helper processes with no vault write access beyond
  their designated working directory.
- OCR is used only when a page yields no text layer; OCR output is a candidate
  text, hash-marked so re-extraction is detectable.
- **OCR is planned, not built** (owner, 2026-12-17; phase 4, because the tax expert needs it). It runs on this
  computer, because tax papers must not go to an online service for this. First candidate: the small PP-OCRv5 models
  for Latin letters, in ONNX, which the embedding model's runtime can also run. Community listings give about 5 MB to find
  the lines and 8 MB to read them; size, licence and checksum are verified before one is pinned. Tesseract is the
  comparison. A PDF page without text is first drawn as a picture. The gate: a made-up set of German
  payslips, receipts and letters, scanned and photographed, with every amount and date compared. An amount
  that was read by OCR is marked so, and the tax expert shows the picture beside it.
- Every passage keeps a text hash. Embedding bytes may be deduplicated by
  (text hash, embedder, model version), but a passage row is never reused
  across document versions: each `vault_file_version` has its own independent
  `passage` references, so provenance — which version produced this text — is
  preserved even when two versions share identical text.

## Search indexes are rebuildable projections

**Full-text search (FTS5).** An FTS5 external-content table over `passage`
provides keyword search with `unicode61` tokenization, supporting mixed English
and German queries. Honest limits: FTS5 provides tokenization and phrase
queries, not morphological analysis; recall expectations must be measured, not
assumed.

**Vector search (implemented).** Embeddings are stored in `passage_embedding` rows
(the vector itself in a `vector` blob) with `embedder_ref` and `model_version`
pinned per row. The model is `multilingual-e5-small`, run locally; the nearest
passages are found by an exact scan, which is fast at personal-archive size
(`sqlite-vec` stays available if that ever stops being true). Search returns
meaning-based matches first and keyword matches after them. The gate closed on
measured results: [24](24-embeddings-plan.md).

Both indexes record build metadata in `index_generation`: a monotonic change
sequence (or equivalent) marking the exact set of passage insert, edit, and
delete operations covered, plus schema version, row count, and state.
Timestamps alone are insufficient — a deletion or a rapid re-edit can be missed
when only a `max(updated_at)` watermark is compared. Rebuilds advance the change
sequence; publication is atomic so a failed rebuild never replaces a serving
index, and the active generation flips only after row counts and hashes are
verified.

**Passages must become short.** Today one page, or one whole text file, is one passage,
and the model reads only its first 512 tokens. Measured with the real model on synthetic
text: a fact alone scored 0.838, the same fact at the start of 60 sentences 0.791, and at
the end 0.769. The cut-off is 0.80, so both long cases were lost. Target: passages of
about 200 to 400 tokens with overlap, and a new measurement afterwards.

**Scale.** The exact scan took a median of 39 ms for 10,000 vectors, 233 ms for 50,000,
and 508 ms for 100,000 (synthetic data), and blocks the server meanwhile. `sqlite-vec` is
the planned next step from about 20,000 passages. A separate vector server is not needed.

**Files beyond text** (planned, last roadmap phase):

| Type   | Made searchable by                                                        |
| ------ | ------------------------------------------------------------------------- |
| Scans  | Local text recognition                                                    |
| Images | Date and place, text in the picture, a local description, an image vector |
| Videos | Local speech to text, and key frames treated as images                    |

Image vectors come from a different model and are never mixed with text vectors.

## Retrieval operations

| Operation       | Purpose                                                                                                  | Authority                         |
| --------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------- |
| Exact lookup    | Current accepted values for typed fields (income, notice period, address). Never answered by similarity. | read grant on the subject         |
| Text search     | Keyword queries over passages with source snippets.                                                      | read grants on matching documents |
| Vector search   | Semantic neighbors for a query or passage.                                                               | same read grants as text search   |
| Graph traversal | Bounded recursive joins over relationships and claims.                                                   | read grants per traversed subject |

All operations pass through the same authorization layer; a result never
reaches a model without a fresh read/process evaluation
([06](06-security-authority.md)). Results carry source references (document,
version, span) so answers can cite evidence.

## Evidence selection and lineage

Retrieval feeds three consumers: answers, drafts, and summaries. Each records
what it used:

- `summary_dependency` rows link a summary to the claims and passages it used,
  so a superseded claim invalidates the summary ([03](03-memory-knowledge-graph.md),
  [04](04-data-model.md)).
- Drafts store the claim and passage references they assumed; revalidation
  checks them before approval ([07](07-agents-workflows.md)).
- Retrieval plans for a run are checkpointed, making it possible to re-derive a
  context after a restart.

## Rebuild procedure

1. Record a new `index_generation` with `state = building` and a target change
   sequence.
2. Build FTS and vector content from passages inserted, edited, or deleted
   since the prior generation's change sequence.
3. Verify row counts and spot-check hashes against the `passage` table.
4. Atomically mark the generation active (the partial unique constraint allows
   exactly one active generation per index family) and record the change
   sequence it covers; the previous generation is retired in the same
   transaction.

Deleting a vault file invalidates its passages and embeddings
(`invalidated_at`) immediately. The authority layer filters deleted or revoked
content out of results at query time, so access is blocked immediately even
before physical projection cleanup runs; FTS and vector rows are removed at the
next rebuild.

## Scale expectations

Single-owner scale — thousands of documents and hundreds of thousands of
passages — is expected to fit SQLite comfortably, but this is a hypothesis to
measure during validation, not a claim ([12](12-roadmap-validation.md)).
