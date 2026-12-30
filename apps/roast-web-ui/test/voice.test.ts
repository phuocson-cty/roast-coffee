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

/** Enough of the browser's sound to see what is started. */
class FakeContext {
  static last: FakeContext;
  state = 'suspended';
  currentTime = 0;
  destination = {};
  started = 0;
  onstatechange = (): void => {};
  constructor() {
    FakeContext.last = this;
  }
  resume = async (): Promise<void> => {};
  private node = () => {
    const param = { value: 0, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    return { gain: param, frequency: param, threshold: param, knee: param, ratio: param, attack: param, release: param, connect: (to: unknown) => to, start: () => this.started++, stop() {}, onended: null };
  };
  createGain = this.node;
  createOscillator = this.node;
  createDynamicsCompressor = this.node;
  become(state: string): void {
    this.state = state;
    this.onstatechange();
  }
}

describe('a sentence that comes before the sound has started (the first tap is Charge)', () => {
  const settled = () => new Promise((r) => setTimeout(r, 0));
  const waiting = (): VoicePlayer => {
    vi.stubGlobal('navigator', {});
    vi.stubGlobal('AudioContext', FakeContext);
    const player = new VoicePlayer(() => {});
    player.unlock();
    player.say({ key: 'charge', value: 195 });
    return player;
  };
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test('is said once it starts', async () => {
    waiting();
    expect(FakeContext.last.started).toBe(0);
    FakeContext.last.become('running');
    await settled();
    expect(FakeContext.last.started).toBeGreaterThan(0);
  });

  test('is dropped when that takes too long, or the voice was turned off', async () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(0);
    waiting();
    now.mockReturnValue(10_000);
    FakeContext.last.become('running');
    await settled();
    expect(FakeContext.last.started).toBe(0);

    waiting().stop();
    FakeContext.last.become('running');
    await settled();
    expect(FakeContext.last.started).toBe(0);
  });
});

describe('beside another app that plays (iPhone, iPad)', () => {
  const unlockWith = (navigator: object): void => {
    vi.stubGlobal('navigator', navigator);
    vi.stubGlobal('AudioContext', FakeContext);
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
