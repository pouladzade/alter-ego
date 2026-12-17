# Task 15: the clone test and re-uploading a deleted document

Board items: "First clone test with 20 made-up questions" and "Uploading a deleted document again
brings it back". Two separate commits. Do the second one first; it is a bug.

## Re-upload

Uploading a file whose path was deleted before adds a version to a record that stays deleted, so the
document is hidden and retention can later remove its content. Find every place involved
(`packages/storage/src/repositories/vault.repository.ts`, the intake in `apps/api/src/documents/`,
retention in `packages/storage/src/operations/`).

- After a re-upload the document is listed, found by word and by meaning, and safe from retention.
- What the owner deleted stays deleted: passages of old versions do not return to search.
- The same holds when the new content is identical to the deleted content, and when its stored file
  was already removed by retention.
- Uploading to a path that was never deleted behaves as before. No migration unless you must.

Commit: `fix: bring a deleted document back when it is uploaded again`.

## Clone test

docs/12 "The clone test". It measures whether the clone answers as the owner would.

- A versioned JSON format, validated with zod: made-up person (facts, a few documents, writing
  examples) and questions with the expected answer. 20 questions in the repository, invented, in
  `tools/clone-test/` : facts, corrected facts, documents, things it must say it does not know,
  things it must not reveal, and short replies in the owner's style.
- Each question names what can be checked by code: must contain, must not contain, must say it does
  not know, language, maximum length. Scoring is a pure, tested function. Style is not judged by
  code: print the answer beside the expected one for the owner.
- `pnpm clone-test` fills a temporary data folder with the made-up person through the app's own
  services, asks each question through the same path the chat uses, prints a score per group and
  writes the result as JSON. `--questions <file>` uses the owner's own file; results and private
  questions go under the data folder or a path the owner gives, never into the repository.
- By default it only checks the file and the scoring with pretend answers, and says so. Asking for
  real answers needs `--live`, because it uses the owner's subscription. Do not run `--live`
  yourself; the lead does. It must never open a browser, and the chat tools that start work must not
  be able to do anything outside the temporary folder.
- Describe it briefly in docs/12 and docs/16.

Commit: `feat: add the clone test`.

## Not yours

`apps/web`, `apps/api/src/experts/`, the gate, the runner, migration 015.

## Done when

Tests for both, with the re-upload test failing before the fix. `pnpm check` and `pnpm smoke` pass.
