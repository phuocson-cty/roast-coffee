import { clipsFor, type VoiceCue } from '@roast/client';
import type { Clips } from './packs';

const CHIME_GAP = 0.16;
/** Two notes before every sentence; three rising ones before the notice that asks for attention. */
const chimeOf = (cue: VoiceCue): number[] => (cue.key === 'soon' ? [660, 880, 1175] : [784, 1047]);

/** The silence (seconds) before a clip, by what comes before it: none inside a phrase, a comma before a number, else a full stop. */
export function gapBefore(clip: string, previous: string | undefined): number {
  if (previous === undefined || previous === 'charge_at') return 0;
  return clip.startsWith('degrees:') ? 0.1 : 0.25;
}

/** The clips are quieter than a podcast (about -19 against -14 LUFS), and a page cannot turn another app down: they are raised. */
const VOICE_GAIN = 2.4;
/** A sentence waits this long (ms) for the sound to start: the tap that allows it is often the press of Charge itself. */
const HOLD_MS = 4000;

/** The way to the speaker for the clips: louder, with the peaks held down so that nothing is distorted. */
export function voiceBus(ctx: BaseAudioContext): AudioNode {
  const gain = ctx.createGain();
  gain.gain.value = VOICE_GAIN;
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -9;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.002;
  limiter.release.value = 0.12;
  gain.connect(limiter).connect(ctx.destination);
  return gain;
}

/** iPhone and iPad (Safari): the page says how its sound meets that of other apps. Elsewhere sounds mix by themselves. */
const audioSession = (): { type: string } | undefined => (navigator as { audioSession?: { type: string } }).audioSession;

/** Here silent mode silences the voice as well (the price of `ambient`). */
export const silentModeMutes = (): boolean => audioSession() !== undefined;

/**
 * Plays one sentence at a time: a chime, then the clips. One that comes while another is spoken waits, and a newer one
 * takes its place. The browser gives sound only after a tap (`unlock` inside one) and may take it back when the
 * page was in the background: `running` tells, and `onState` says when it changed.
 */
export class VoicePlayer {
  private ctx: AudioContext | null = null;
  private clips: Clips = {};
  private buffers = new Map<string, Promise<AudioBuffer>>();
  private bus: AudioNode | null = null;
  private waiting: VoiceCue | null = null;
  /** Came before the sound had started. */
  private held: { cue: VoiceCue; at: number } | null = null;
  private speaking = false;
  /** Bumped by `stop`: a sentence that was being prepared is then not started. */
  private turn = 0;
  private sources: AudioScheduledSourceNode[] = [];

  constructor(private readonly onState: () => void) {}

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Call inside a tap or a key press. */
  unlock(): void {
    if (!this.ctx) {
      // Over a podcast or music, without stopping it. `playback` would sound in silent mode too, but it pauses the other
      // app, and is itself cut off when that one plays again.
      const session = audioSession();
      if (session) session.type = 'ambient';
      this.ctx = new AudioContext();
      this.bus = voiceBus(this.ctx);
      this.ctx.onstatechange = () => {
        // A sentence the browser cut off never ends by itself.
        if (!this.running) this.silence();
        this.onState();
        const held = this.held;
        if (!this.running || !held) return;
        this.held = null;
        if (performance.now() - held.at < HOLD_MS) this.say(held.cue);
      };
    }
    if (!this.running) void this.ctx.resume().catch(() => {});
  }

  use(clips: Clips): void {
    if (clips === this.clips) return;
    this.stop();
    this.clips = clips;
    this.buffers.clear();
  }

  say(cue: VoiceCue): void {
    if (!this.running) {
      this.held = { cue, at: performance.now() };
      return;
    }
    if (this.speaking) this.waiting = cue;
    else void this.speak(cue);
  }

  stop(): void {
    this.held = null;
    this.silence();
  }

  private silence(): void {
    this.turn++;
    this.waiting = null;
    this.speaking = false;
    for (const s of this.sources) {
      s.onended = null;
      try {
        s.stop();
      } catch {
        // it had not started
      }
    }
    this.sources = [];
  }

  private async speak(cue: VoiceCue): Promise<void> {
    const ctx = this.ctx!;
    const turn = this.turn;
    this.speaking = true;
    const names = clipsFor(cue, (name) => Object.hasOwn(this.clips, name)).filter((name) => Object.hasOwn(this.clips, name));
    let buffers: AudioBuffer[] = [];
    try {
      buffers = await Promise.all(names.map((name) => this.decoded(name)));
    } catch {
      // a clip this browser cannot play: the chime alone still says that something happened
    }
    if (turn !== this.turn) return;

    this.sources = [];
    let at = this.chime(chimeOf(cue), ctx.currentTime + 0.05);
    buffers.forEach((buffer, i) => {
      at += gapBefore(names[i]!, names[i - 1]);
      const source = ctx.createBufferSource();
      source.buffer = buffer;
      source.connect(this.bus!);
      source.start(at);
      at += buffer.duration;
      this.sources.push(source);
    });
    this.sources.at(-1)!.onended = () => {
      this.speaking = false;
      const next = this.waiting;
      this.waiting = null;
      if (next) this.say(next);
    };
  }

  /** Returns when the voice may begin. */
  private chime(notes: number[], start: number): number {
    const ctx = this.ctx!;
    notes.forEach((hz, i) => {
      const at = start + i * CHIME_GAP;
      const tone = ctx.createOscillator();
      const level = ctx.createGain();
      tone.frequency.value = hz;
      level.gain.setValueAtTime(0, at);
      level.gain.linearRampToValueAtTime(0.5, at + 0.02);
      level.gain.exponentialRampToValueAtTime(0.001, at + 0.4);
      tone.connect(level).connect(ctx.destination);
      tone.start(at);
      tone.stop(at + 0.45);
      this.sources.push(tone);
    });
    return start + notes.length * CHIME_GAP + 0.25;
  }

  private decoded(name: string): Promise<AudioBuffer> {
    let found = this.buffers.get(name);
    if (!found) {
      const bytes = Uint8Array.from(atob(this.clips[name]!), (c) => c.charCodeAt(0));
      found = this.ctx!.decodeAudioData(bytes.buffer);
      this.buffers.set(name, found);
    }
    return found;
  }
}
