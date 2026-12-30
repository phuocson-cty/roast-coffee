import { afterEach, describe, expect, test, vi } from 'vitest';
import { changeVoice, fetchClips, fetchVoices, megabytes } from '../src/voice/packs';
import { gapBefore, silentModeMutes, VoicePlayer } from '../src/voice/player';
import { loadVoiceOn, voiceStatus } from '../src/voice/voiceState';

const answer = (status: number, body: unknown = {}): typeof fetch => async () => new Response(JSON.stringify(body), { status });
const down: typeof fetch = async () => {
  throw new TypeError('offline');
};

describe('the voices on the Pi', () => {
  const voices = [{ lang: 'vi', bytes: 1_500_000, installed: true }];

  test('the list, and null when it cannot be read', async () => {
    expect(await fetchVoices(answer(200, { voices }))).toEqual(voices);
    expect(await fetchVoices(answer(401, { error: 'unauthorized' }))).toBeNull();
    expect(await fetchVoices(down)).toBeNull();
  });

  test('a voice that is not there is told apart from a server that is not', async () => {
    expect(await fetchClips('vi', answer(200, { clips: { on: 'AAAA' } }))).toEqual({ on: 'AAAA' });
    expect(await fetchClips('vi', answer(404, { error: 'not_installed' }))).toBe('missing');
    expect(await fetchClips('vi', answer(500))).toBeNull();
    expect(await fetchClips('vi', down)).toBeNull();
  });

  test('a download that failed gives null', async () => {
    expect(await changeVoice('vi', 'PUT', answer(200, { voices }))).toEqual(voices);
    expect(await changeVoice('vi', 'PUT', answer(502, { error: 'download_failed' }))).toBeNull();
  });

  test('the size shown', () => {
    expect(megabytes(1_577_027)).toBeCloseTo(1.6, 1);
    expect(megabytes(10)).toBe(0.1);
  });
});

describe('the sound button', () => {
  test('is off until it was turned on here', () => {
    expect(loadVoiceOn({ getItem: () => null })).toBe(false);
    expect(loadVoiceOn({ getItem: () => 'on' })).toBe(true);
    expect(
      loadVoiceOn({
        getItem: () => {
          throw new Error('private mode');
        },
      }),
    ).toBe(false);
  });

  test('waits for a tap while the browser gives no sound or the voice is not on the Pi', () => {
    const here = { lang: 'vi', clips: {} };
    expect(voiceStatus(false, true, here)).toBe('off');
    expect(voiceStatus(true, true, here)).toBe('on');
    expect(voiceStatus(true, false, here)).toBe('waiting');
    expect(voiceStatus(true, true, { lang: 'vi', clips: 'missing' })).toBe('waiting');
  });
});

test('pauses: none inside a phrase, a comma before a number, a full stop between sentences', () => {
  expect(gapBefore('charge', undefined)).toBe(0);
  expect(gapBefore('charge_at', 'charge')).toBe(0.25);
  expect(gapBefore('degrees:200', 'charge_at')).toBe(0);
  expect(gapBefore('degrees:145', 'dry')).toBe(0.1);
  expect(gapBefore('maillard', 'degrees:145')).toBe(0.25);
});

describe('beside another app that plays (iPhone, iPad)', () => {
  const unlockWith = (navigator: object): void => {
    vi.stubGlobal('navigator', navigator);
    vi.stubGlobal('AudioContext', class { state = 'suspended'; resume = async () => {}; });
    new VoicePlayer(() => {}).unlock();
  };
  afterEach(() => vi.unstubAllGlobals());

  test('the voice mixes with it instead of stopping it, and silent mode is mentioned', () => {
    const audioSession = { type: 'auto' };
    unlockWith({ audioSession });
    expect(audioSession.type).toBe('ambient');
    expect(silentModeMutes()).toBe(true);
  });

  test('a browser without audio sessions is left alone', () => {
    unlockWith({});
    expect(silentModeMutes()).toBe(false);
  });
});
