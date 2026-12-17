"""Speaks sentences with Chatterbox for the app (apps/api/src/voice/local-worker.ts).

Started by the app as: python -I chatterbox.py <model folder>
One JSON request per line on stdin: {"text": "...", "language": "en"}
One JSON answer per line on stdout: {"ready": true}, {"wav": "<base64>"} or {"error": "<kind>"}
It ends when stdin closes, so it never outlives the app. Nothing is written to disk,
and errors carry only their kind, never the text.
"""

import base64
import io
import json
import os
import sys
import wave

# Libraries print to stdout too; the answers get the real one for themselves.
answers = os.fdopen(os.dup(1), "w", buffering=1, encoding="utf-8")
os.dup2(2, 1)


def answer(message):
    answers.write(json.dumps(message) + "\n")


def as_wav(samples, rate):
    sound = io.BytesIO()
    with wave.open(sound, "wb") as file:
        file.setnchannels(1)
        file.setsampwidth(2)
        file.setframerate(rate)
        file.writeframes((samples.clip(-1, 1) * 32767).astype("<i2").tobytes())
    return base64.b64encode(sound.getvalue()).decode("ascii")


def main():
    try:
        import torch
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS

        if not torch.cuda.is_available():
            answer({"error": "NoGraphicsCard"})
            return
        model = ChatterboxMultilingualTTS.from_local(sys.argv[1], "cuda", t3_model="v3")
        # The first sentence is slower than the others; that belongs to getting ready.
        model.generate("Ready.", language_id="en")
    except Exception as error:
        answer({"error": type(error).__name__})
        return
    answer({"ready": True})
    for line in sys.stdin:
        try:
            request = json.loads(line)
            sound = model.generate(request["text"], language_id=request["language"])
            answer({"wav": as_wav(sound.squeeze(0).cpu().numpy(), model.sr)})
        except Exception as error:
            answer({"error": type(error).__name__})


main()
