"""Offline Lucia voice. Only synthesized audio is held in memory."""
from io import BytesIO
import json
from pathlib import Path
import queue
import sys
import threading
import wave
import winsound

from kokoro_onnx import Kokoro
import numpy as np
import onnxruntime as ort

models = Path(__file__).parent / "models"
options = ort.SessionOptions()
options.intra_op_num_threads = 4
session = ort.InferenceSession(str(models / "kokoro.onnx"), sess_options=options,
                              providers=["CPUExecutionProvider"])
engine = Kokoro.from_session(session, str(models / "voices.bin"))
style = (engine.get_voice_style("af_heart") * .55
         + engine.get_voice_style("af_bella") * .30
         + engine.get_voice_style("bf_emma") * .15)


def synthesize(text):
    samples, rate = engine.create(text, voice=style, speed=1.08, lang="en-us")
    audio = BytesIO()
    with wave.open(audio, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())
    return audio.getvalue()


requests = queue.Queue()
generation = 0


def playback():
    while True:
        ticket, text = requests.get()
        if ticket != generation:
            continue
        try:
            audio = synthesize(text)
            if ticket == generation:
                winsound.PlaySound(audio, winsound.SND_MEMORY)
        except Exception:
            print("failed", flush=True)


if __name__ == "__main__":
    if "--check" in sys.argv:
        audio = synthesize("Hi, I'm Lucia. Your reply is ready.")
        assert audio.startswith(b"RIFF") and len(audio) > 24000
        print("Lucia voice ready", len(audio))
    else:
        threading.Thread(target=playback, daemon=True).start()
        for line in sys.stdin:
            generation += 1
            winsound.PlaySound(None, 0)
            phrase = json.loads(line)
            if phrase:
                requests.put((generation, phrase))
