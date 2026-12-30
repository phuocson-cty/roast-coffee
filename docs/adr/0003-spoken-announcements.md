# Spoken announcements are recorded clips, played by each device

Accepted 2026-12-30.

The web app says the main events of a roast aloud, in Vietnamese or English. The sentences are clips recorded once with a
speech model (`tools/voices`), not made on the device or on the Pi. The browser's own speech voice was the main alternative: it
costs nothing to make, but which voices exist differs by phone, some phones have no Vietnamese one, and some need the
Internet. Making speech on the Pi during a roast would add heavy work to the machine that records the batch.

- **Each language is a separate download** to the Pi, from a GitHub release, and only when someone asks for it. The app names
  the exact file by size and hash (`apps/roast-web/src/voicePacks.ts`) and uses nothing else. A number is recorded once and
  joined to every phrase, which keeps a language under 2 MB.
- **The device decides what to say** (`packages/client/src/voice.ts`), from the messages it already gets. roastd only adds
  the usual first crack temperature to its snapshot. The notice that first crack is near is not an event: it is not stored,
  exported or mailed.
- **On an iPhone or iPad it mixes with other apps** (audio session `ambient`), so an operator can follow a podcast and the
  roast. The first version used `playback`, which sounds in silent mode too but stops the other app and is stopped by it. A page has no way to
  lower another app's sound (WebKit has no such setting), so the clips are played louder instead.
- **What is past is never said:** not after a reload, a reconnection or a phone waking up.

Consequences: changing a sentence means recording it again and publishing a new file. The page is plain HTTP, so it cannot
keep the screen awake; the device's own auto-lock has to be off.
