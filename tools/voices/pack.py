"""Packs the WAV files of one language into the file that roast-web downloads, and prints its catalog entry.

Usage: python pack.py vi|en WAV_DIR OUT_DIR     Needs ffmpeg. Also writes sample-<lang>.wav: one roast, to listen to.
"""
import base64
import gzip
import hashlib
import json
import pathlib
import subprocess
import sys

import numpy
import soundfile

from synth import texts

RATE = 24000
BITRATE = "32k"
LEVEL = 0.12  # RMS of every clip, so that no part of a sentence is louder than another


def clean(file: pathlib.Path) -> numpy.ndarray:
    """The clip at RATE, without the silence around it, at the common level."""
    raw = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-i", str(file), "-ar", str(RATE), "-ac", "1", "-f", "f32le", "-"], capture_output=True, check=True
    ).stdout
    audio = numpy.frombuffer(raw, numpy.float32).copy()
    frame = RATE // 100
    loud = numpy.sqrt((audio[: len(audio) // frame * frame].reshape(-1, frame) ** 2).mean(axis=1))
    voiced = numpy.flatnonzero(loud > loud.max() * 0.03)
    # 30 ms before the first sound and 60 ms after the last one keep soft consonants whole.
    audio = audio[max(0, voiced[0] - 3) * frame : (voiced[-1] + 7) * frame]
    audio *= LEVEL / numpy.sqrt((audio**2).mean())
    audio = numpy.tanh(audio * 1.0) if abs(audio).max() > 0.95 else audio
    ramp = numpy.linspace(0, 1, frame // 2, dtype=numpy.float32)
    audio[: len(ramp)] *= ramp
    audio[-len(ramp) :] *= ramp[::-1]
    return audio


def mp3(audio: numpy.ndarray) -> bytes:
    cmd = ["ffmpeg", "-loglevel", "error", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-", "-b:a", BITRATE, "-map_metadata", "-1", "-id3v2_version", "0", "-f", "mp3", "-"]
    return subprocess.run(cmd, input=audio.astype(numpy.float32).tobytes(), capture_output=True, check=True).stdout


ROAST = ["on", "", "charge", "charge_at", "degrees:200", "", "tp", "degrees:91", "", "dry", "degrees:145", "maillard", "", "soon", "", "fc", "degrees:195", "", "drop", "total:12"]


def roast(clips: dict[str, numpy.ndarray]) -> numpy.ndarray:
    """One roast's sentences, with the pauses the app makes (apps/roast-web-ui/src/voice/player.ts)."""
    out, previous = [], None
    for name in ROAST:
        if name == "":
            out.append(numpy.zeros(RATE))
            previous = None
            continue
        pause = 0 if previous in (None, "charge_at") else 0.1 if name.startswith("degrees") else 0.25
        out += [numpy.zeros(int(pause * RATE)), clips[name]]
        previous = name
    return numpy.concatenate(out)


def main() -> None:
    lang, wavs, out = sys.argv[1], pathlib.Path(sys.argv[2]), pathlib.Path(sys.argv[3])
    clips = {key: clean(wavs / f"{key.replace(':', '_n')}.wav") for key in texts(lang)}
    body = json.dumps({"clips": {k: base64.b64encode(mp3(a)).decode() for k, a in clips.items()}}, separators=(",", ":"))
    packed = gzip.compress(body.encode(), 9, mtime=0)
    out.mkdir(parents=True, exist_ok=True)
    (out / f"voice-{lang}.json.gz").write_bytes(packed)
    soundfile.write(out / f"sample-{lang}.wav", roast(clips), RATE)
    print(f"  {lang}: {{ bytes: {len(packed)}, sha256: '{hashlib.sha256(packed).hexdigest()}' }},")


if __name__ == "__main__":
    main()
