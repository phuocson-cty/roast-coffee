import type { Clips } from './packs';

export const VOICE_STORAGE_KEY = 'roast.voice';

/** Whether the voice was left on, on this device. Off until someone turns it on. */
export function loadVoiceOn(storage: Pick<Storage, 'getItem'>): boolean {
  try {
    return storage.getItem(VOICE_STORAGE_KEY) === 'on';
  } catch {
    return false;
  }
}

/** The clips of the screen's language: null while not asked yet or not reachable. */
export type Loaded = { lang: string; clips: Clips | 'missing' } | null;

/**
 * What the sound button shows. `waiting`: on, but nothing can be heard until it is tapped (the browser wants a tap first, or
 * the voice of the language now on the screen is not on the Pi).
 */
export type VoiceStatus = 'off' | 'on' | 'waiting';

export function voiceStatus(on: boolean, running: boolean, loaded: Loaded): VoiceStatus {
  if (!on) return 'off';
  return running && loaded?.clips !== 'missing' ? 'on' : 'waiting';
}
