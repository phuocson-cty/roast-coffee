"""Speaks every phrase of one language into WAV files. See README.md.

Usage: python synth.py vi|en OUT_DIR [--only KEY ...] [--part I/N]
"""
import argparse
import json
import pathlib

import soundfile

PHRASES = json.loads((pathlib.Path(__file__).parent / "phrases.json").read_text("utf8"))
VIENEU_VOICE = "Mai Anh"
KOKORO_VOICE = "af_heart"


def texts(lang: str) -> dict[str, str]:
    """Every clip key and what it says: `charge`, `degrees:200`, …"""
    # A phrase written out for one number (`total:1`) wins over the pattern.
    out: dict[str, str] = {k: v for k, v in PHRASES[lang].items() if ":" in k}
    for key, text in PHRASES[lang].items():
        if key in PHRASES["ranges"]:
            low, high = PHRASES["ranges"][key]
            for n in range(low, high + 1):
                out.setdefault(f"{key}:{n}", text.replace("{n}", str(n)))
        else:
            out[key] = text
    return out


def vietnamese():
    from vieneu import Vieneu

    tts = Vieneu()
    return lambda text: (tts.infer(text, voice=VIENEU_VOICE, temperature=0.6), 48000)


def english():
    import numpy
    from huggingface_hub import hf_hub_download
    from kokoro_onnx import Kokoro

    repo = "onnx-community/Kokoro-82M-v1.0-ONNX"
    style = numpy.fromfile(hf_hub_download(repo, f"voices/{KOKORO_VOICE}.bin"), numpy.float32).reshape(-1, 1, 256)
    voices = pathlib.Path("kokoro-voices.npz").resolve()
    numpy.savez(voices, **{KOKORO_VOICE: style})
    tts = Kokoro(hf_hub_download(repo, "onnx/model.onnx"), str(voices))
    return lambda text: tts.create(text, voice=KOKORO_VOICE, speed=1.0, lang="en-us")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("lang", choices=["vi", "en"])
    p.add_argument("out", type=pathlib.Path)
    p.add_argument("--only", nargs="*")
    p.add_argument("--part", default="1/1")
    a = p.parse_args()
    part, parts = map(int, a.part.split("/"))
    todo = {k: v for i, (k, v) in enumerate(texts(a.lang).items()) if i % parts == part - 1 and (not a.only or k in a.only)}
    a.out.mkdir(parents=True, exist_ok=True)
    speak = {"vi": vietnamese, "en": english}[a.lang]()
    for key, text in todo.items():
        file = a.out / f"{key.replace(':', '_n')}.wav"
        if file.exists() and not a.only:
            continue
        audio, rate = speak(text)
        soundfile.write(file, audio, rate)


if __name__ == "__main__":
    main()
