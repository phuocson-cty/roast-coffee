# Recording the voices

These scripts make the files that `roast-web` downloads for the spoken announcements. They run on a developer's computer, never
on the Pi. `phrases.json` holds every sentence; `packages/client/src/voice.ts` (`clipsFor`) puts the clips together.

| Language | Model | Voice | Licence of the model |
|---|---|---|---|
| `vi` | [VieNeu-TTS v3 Turbo](https://huggingface.co/pnnbao-ump/VieNeu-TTS-v3-Turbo), Phạm Nguyễn Ngọc Bảo | Mai Anh | Apache 2.0, preset voices included |
| `en` | [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M), hexgrad | af_heart (US) | Apache 2.0 |

Use preset voices only; do not clone a person's voice.

## Steps

Needs Python 3.12 or later and `ffmpeg`. The models are about 1 GB. Work in a folder outside the repository.

```bash
python3 -m venv v && v/bin/pip install vieneu kokoro-onnx faster-whisper soundfile
S=/path/to/roast-coffee/tools/voices
v/bin/python $S/synth.py vi wav-vi          # one WAV per clip; --only KEY … makes some of them again
v/bin/python $S/check.py vi wav-vi          # speech recognition: lists clips whose number was not heard
v/bin/python $S/pack.py vi wav-vi packs     # packs/voice-vi.json.gz, and packs/sample-vi.wav to listen to
```

Make the clips on `check.py`'s list again until it is empty, and listen to the sample: the check does not hear a wrong tone.

`pack.py` prints the catalog entry. Put it in `apps/roast-web/src/voicePacks.ts`, and publish the file in a **new** GitHub
release (`voices-2`, …), with `VOICES_URL` changed to it. Never replace a file in a release: apps already installed ask for
the exact file they know.

A new language also needs its block in `phrases.json` and its model in `synth.py`.
