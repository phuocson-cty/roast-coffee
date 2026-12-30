"""Listens to the WAV files of one language with speech recognition and lists those that do not say their number.

Usage: python check.py vi|en DIR [--all] [--part I/N]     Prints `key | heard`; --all prints every clip.
"""
import argparse
import pathlib
import re

import numpy
import soundfile
from faster_whisper import WhisperModel

from synth import texts

ONES = {"một": "1", "one": "1"}


def heard(model: WhisperModel, file: pathlib.Path, lang: str) -> str:
    audio, rate = soundfile.read(file, dtype="float32")
    x = numpy.arange(0, len(audio), rate / 16000)
    audio = numpy.interp(x, numpy.arange(len(audio)), audio).astype(numpy.float32)
    quiet = numpy.zeros(8000, numpy.float32)
    segments, _ = model.transcribe(numpy.concatenate([quiet, audio, quiet]), language=lang, beam_size=1)
    return " ".join(s.text.strip() for s in segments)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("lang", choices=["vi", "en"])
    p.add_argument("dir", type=pathlib.Path)
    p.add_argument("--all", action="store_true")
    p.add_argument("--part", default="1/1")
    a = p.parse_args()
    part, parts = map(int, a.part.split("/"))
    model = WhisperModel("large-v3-turbo", compute_type="int8", cpu_threads=4 // parts)
    for i, key in enumerate(texts(a.lang)):
        file = a.dir / f"{key.replace(':', '_n')}.wav"
        if i % parts != part - 1 or not file.exists():
            continue
        said = heard(model, file, a.lang)
        numbers = [ONES.get(w, w) for w in re.findall(r"\d+|một|one", said.lower())]
        ok = ":" not in key or key.split(":")[1] in numbers
        if a.all or not ok:
            print(f"{'ok ' if ok else 'BAD'} {key} | {said}", flush=True)


if __name__ == "__main__":
    main()
