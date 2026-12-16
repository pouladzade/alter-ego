# Voice plan

Status: plan, nothing built. Voice is a third way into the central agent
([20](20-browser-agent.md)), next to typing and the manual screens. It adds no new
powers: a spoken request goes through the same chat agent, the same tools, the same
limits and the same audit log as a typed one.

## Principles

1. **Local first.** Audio never leaves the laptop by default. Speech is turned into
   text on the machine; only the text reaches the chat agent, as it does today.
2. **Push to talk before hands-free.** The owner holds a key or button to speak.
   No always-listening microphone and no wake word.
3. **No audio is kept.** The recording is discarded as soon as it is transcribed.
   Only the text is stored, as an ordinary chat event marked `source: "voice"`.
4. **Stop is not negotiable.** Saying "stop" (or pressing the key) stops the runner
   directly, without the language model in the path, at any time.
5. **A misheard word must not act.** Voice requests that change data or start work
   show what the agent understood and wait for one tap or "yes" before running.

## Options considered

| Part    | Option                                          | Verdict                                                                                                                   |
| ------- | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Speech  | Browser speech recognition (Web Speech API)     | Easy, but Chrome sends the audio to Google. Offer only as an explicit opt-in fallback, off by default.                    |
| to text | Local Whisper (`whisper.cpp` or faster-whisper) | **Recommended.** Runs offline, handles English and German, one downloaded model file, CPU is enough for short utterances. |
| to text | Cloud speech API                                | Rejected: needs a separate key and billing, against the settled subscription-only decision, and sends audio out.          |
| Speech  | Browser `speechSynthesis` voices                | **Recommended first.** Free, local, no dependency; quality varies by system voice.                                        |
| out     | Local neural voice (Piper)                      | Later, optional, if system voices are not good enough.                                                                    |

## Phases

**Phase 1: dictate into chat (speech to text).**

- Browser records with `MediaRecorder` while the owner holds a mic button or key
  (works on `127.0.0.1`, which is a secure context). Audio goes to a new loopback
  endpoint `POST /api/voice/transcribe` (session and CSRF protected, size and
  length limits, WAV or WebM).
- The API hands the audio to a local transcriber behind a small interface
  (`Transcriber`), returns text, and deletes the file. The text lands in the
  existing chat box for the owner to read and send; auto-send is a setting, off by
  default.
- Setup: a "Voice" section in Settings shows whether the model file is present,
  downloads it on request (checksum verified), and tests the microphone.
- Language: auto-detect, with a setting to pin English or German.

**Phase 2: spoken replies (text to speech).**

- A speaker button on assistant messages, plus an optional "read replies aloud"
  setting. Speak the assistant's final message only, never tool payloads, event
  logs or raw web content. Cancel speech instantly on any key, on Stop, or when the
  owner starts talking.
- Long answers are summarized by the agent into a short spoken form on request
  ("say it short"), not truncated mid-sentence.

**Phase 3: hands-free conversation mode (optional).**

- Voice activity detection ends an utterance automatically. A visible, always-on
  indicator shows the mic is live, with a one-key mute. Off by default and off
  whenever the runner is working on a live submission.

Not planned: wake word, phone or remote access, voice cloning, storing recordings.

## Safety and audit

- Chat events from voice carry `data.source = "voice"`; audited assistant tool rows
  record the same source, so the activity log shows what was spoken versus typed.
- A fixed, tiny command set bypasses the model and runs directly: **stop**, **pause
  autopilot**, **mute**. Everything else goes through the chat agent.
- Confirmation rule (principle 5): for tools flagged `writes`, and always for
  start runner, queue application, send mail, show the interpreted request in the
  UI and wait for confirmation. Read-only questions answer immediately.
- Transcripts are untrusted input like any chat text; the agent's existing rules
  about invention and limits apply unchanged. Text read aloud from web pages is
  never treated as an instruction.
- The microphone is requested only after the owner presses the mic control, and the
  UI shows a clear recording indicator while it is live.

## Design needs (for the Cortex system)

- Mic button states: idle, recording, transcribing, error, with captions in text, not
  color only.
- A "heard" confirmation card for voice requests that need confirmation.
- The Cortex field gets no extra effects for voice; it keeps showing real agent events
  only.

## Open decisions for the owner

1. Which languages to support first (English and German assumed).
2. Whisper model size: small (about 0.5 GB, fast, good) or medium (about 1.5 GB,
   better for accents). Recommendation: small.
3. Auto-send after transcription, or always review first. Recommendation: review.
4. Whether browser speech recognition may exist as an opt-in fallback despite sending
   audio to a third party. Recommendation: no.

## Task breakdown (for worker tasks)

1. `Transcriber` interface, local Whisper adapter, model download and checksum, endpoint
   with limits, tests with a fake transcriber.
2. Web: mic control, recording, transcribe call, Settings voice section, draft preservation.
3. Direct commands (stop, pause autopilot, mute) and the confirmation card.
4. Speech output: speaker button, setting, cancel behavior.
5. Phase 3 only after phases 1 and 2 are used for a while.
