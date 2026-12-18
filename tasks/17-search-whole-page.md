# Task 17: search by meaning covers the whole page

Board item: "Search by meaning covers the whole page". Background: `docs/24-embeddings-plan.md`, sections
"As built" and "Next", and `docs/05-documents-retrieval.md`.

Today every page of a document is one passage (`apps/api/src/documents/documents.service.ts`, the loop after
`extractText`). The embedding model reads only about the first 512 tokens, so the rest of a long page is found
by keyword only.

## 1. Short passages

- A pure, tested function (for example `packages/storage/src/extraction/passages.ts`) that cuts the text of
  one page into passages of about 200 to 400 tokens. Count tokens roughly as words (about 250 words aim,
  350 words most). Cut at paragraph ends first, then at sentence ends, then at word ends; never inside a word.
  Consecutive passages share about 40 words, so a fact on a boundary is whole in one of them.
- Each passage keeps exact `startOffset` and `endOffset` into the page text; `text` equals
  `page.slice(startOffset, endOffset)`. A short page stays one passage. Empty and whitespace-only text gives
  no passage.
- Upload uses it. Pages and page hashes stay as they are.

## 2. Existing documents

A one-time job at start (idempotent, resumable, in the background like the embedding indexing in
`apps/api/src/embeddings/embedding.service.ts`): every current passage longer than the limit is replaced by
its short passages, page number and offsets kept correct. Replacing means: the old passage is invalidated the
way deletion already does it (keyword index and vectors included), the new ones are added and get indexed by
the normal background indexing. Find how the keyword index (FTS) is kept in step and follow it. No migration
unless you must; if you add one, follow `tasks/_rules.md` rules 6 and 7. Deleted documents stay deleted.

## 3. Plain questions as keyword queries

Keyword search finds nothing for "What is my notice period?" while "notice period" works. In the keyword path
of `apps/api/src/retrieval/retrieval.service.ts` (or the search repository it uses): when the query as written
has no hit, drop question words and common filler words in English and German (a small fixed list in code,
tested), then search again before the existing "any of its words" fallback.

## Not to do

- No change to the model, the cut-off of 0.80, the ranking mix, or the routes.
- No network in tests. Tests use a fake embedder as the existing embedding tests do.

## Done when

- Tests show: a long made-up page is cut into several passages with correct offsets and overlap; a fact in the
  last paragraph of a long page is in its own passage and is returned by meaning search with the fake
  embedder; existing long passages are replaced once and a second run changes nothing; a deleted document
  is not brought back; "What is my notice period?" finds the passage with "notice period" by keyword; the
  existing search and embedding tests still pass unchanged.
- `docs/24-embeddings-plan.md`: "As built" mentions short passages and the question words; "Next" item 1 and 3
  marked done. `docs/05-documents-retrieval.md` updated where it says one passage per page.
- `pnpm check` passes.
- One commit: `feat(search): short passages so the whole page is found by meaning`.
