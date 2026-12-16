# Task 09: voice transcription API (backend only)

Plan and decisions: [docs/22-voice-plan.md](../docs/22-voice-plan.md), phase 1,
backend part. English only. Do not touch `apps/web`. Do not download models or
run real speech recognition; tests use a fake transcriber.

## Do

1. `apps/api/src/voice/`: a `VoiceModule` with
   - `Transcriber` interface: `transcribe(audioPath: string): Promise<string>`.
   - `WhisperCppTranscriber`: runs a local `whisper.cpp` command line program with
     `execFile` (never a shell; arguments as an array). Configured by env vars
     `ALTER_EGO_WHISPER_PATH` (executable) and `ALTER_EGO_WHISPER_MODEL`
     (model file path); language fixed to `en`; timeout 60 s; returns trimmed
     text; a clear error when either is missing or the process fails.
   - `VoiceService`: writes the uploaded audio to a temp file in a private temp
     directory, calls the transcriber, always deletes the file (also on error),
     returns `{ text }`.
   - `GET /api/voice/status`: `{ available: boolean, reason?: string }` (is the
     executable and model present).
   - `POST /api/voice/transcribe`: owner session and CSRF protected like the other
     routes; raw audio body (`audio/webm`, `audio/wav`, `audio/ogg`), maximum 5 MB
     and the content type checked; 413/415 style errors using the app's error
     format; returns `{ text }`. The text is returned only, not stored.
2. If `whisper.cpp` needs WAV input and the upload is WebM, document the required
   conversion step in the module comment and make the adapter call `ffmpeg` (also
   `execFile`, path from `ALTER_EGO_FFMPEG_PATH`, default `ffmpeg`) before
   transcribing; report a clear error when it is missing.
3. Register the module in `app.module.ts`. Add the shared zod schemas for the
   request result and status in `packages/shared`.
4. Tests (fake transcriber): success deletes the temp file; failure deletes the
   temp file; oversized and wrong content type are rejected; status when not
   configured; unauthenticated request is rejected; no audio file remains in the
   temp directory after any path.
5. Docs: add the env vars to `README.md` and the Browser agent/operations notes in
   `docs/16-operations.md` under a short "Voice" heading; add to `CHANGELOG.md`
   Unreleased.

## Do not

- No new npm dependencies. No logging of audio or transcript text.
- No shell strings, no network calls, no model downloads.
- No `any`, no `!`, no `eslint-disable`.

## Done when

`pnpm check` and `pnpm smoke` pass. One commit:
`feat(api): add the local voice transcription endpoint`.
