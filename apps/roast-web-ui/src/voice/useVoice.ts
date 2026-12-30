import { useCallback, useEffect, useRef, useState } from 'react';
import { Announcer } from '@roast/client';
import { t, type Locale } from '@roast/i18n';
import type { ServerMessage } from '@roast/protocol/browser';
import { changeVoice, fetchClips, fetchVoices, type VoiceInfo } from './packs';
import { silentModeMutes, VoicePlayer } from './player';
import { loadVoiceOn, VOICE_STORAGE_KEY, voiceStatus, type Loaded, type VoiceStatus } from './voiceState';

export interface VoiceDeps {
  locale: Locale;
  /** The app is open (its PIN entered): the server answers. */
  enabled: boolean;
  onServer(fn: (m: ServerMessage) => void): void;
  notify(text: string, kind: 'info' | 'error'): void;
}

export interface Voice {
  status: VoiceStatus;
  /** The sound button. */
  press(): void;
  /** The voice to download that the button asks about, or null. */
  ask: VoiceInfo | null;
  answer(download: boolean): void;
  /** The voices on offer; null: not read yet. */
  voices: VoiceInfo[] | null;
  /** The language being downloaded or removed. */
  busy: string | null;
  refresh(): void;
  change(lang: string, method: 'PUT' | 'DELETE'): void;
}

function store(on: boolean): void {
  try {
    window.localStorage.setItem(VOICE_STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // private mode: the choice lasts until the page closes
  }
}

/** Says the roast's main events aloud on this device, in the language of the screen, while its sound button is on. */
export function useVoice({ locale, enabled, onServer, notify }: VoiceDeps): Voice {
  const [on, setOn] = useState(() => loadVoiceOn(window.localStorage));
  const [loaded, setLoaded] = useState<Loaded>(null);
  const [voices, setVoices] = useState<VoiceInfo[] | null>(null);
  const [ask, setAsk] = useState<VoiceInfo | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [running, setRunning] = useState(false);
  const player = useRef<VoicePlayer | null>(null);
  player.current ??= new VoicePlayer(() => setRunning(player.current!.running));
  const announcer = useRef<Announcer | null>(null);
  announcer.current ??= new Announcer();

  const here = loaded?.lang === locale ? loaded : null;
  const status = voiceStatus(on, running, here);
  const live = useRef({ on, locale, here });
  live.current = { on, locale, here };

  // Every message, spoken or not: turning the voice on mid-batch must not bring back what is past.
  useEffect(() => {
    onServer((msg) => {
      const cue = announcer.current!.handle(msg, Date.now());
      if (cue && live.current.on && live.current.here) player.current!.say(cue);
    });
  }, [onServer]);

  /** Reads the clips of `lang`; what it found, or null when the server did not answer. */
  const load = useCallback(async (lang: string): Promise<Loaded> => {
    const clips = await fetchClips(lang);
    if (clips === null || live.current.locale !== lang) return null;
    const next = { lang, clips };
    if (clips !== 'missing') player.current!.use(clips);
    setLoaded(next);
    return next;
  }, []);

  // On from the last visit, or the language changed while on. Asked again when it did not answer.
  useEffect(() => {
    if (!on || !enabled || here !== null) return;
    player.current!.stop(); // a sentence in the language just left
    let timer: ReturnType<typeof setTimeout> | undefined;
    let left = false;
    const attempt = async (): Promise<void> => {
      if ((await load(locale)) === null && !left) timer = setTimeout(() => void attempt(), 5000);
    };
    void attempt();
    return () => {
      left = true;
      clearTimeout(timer);
    };
  }, [on, enabled, locale, here, load]);

  // The browser gives sound only in answer to a tap: any tap or key on the page will do.
  useEffect(() => {
    if (!on || running) return;
    const unlock = (): void => player.current!.unlock();
    window.addEventListener('click', unlock, true);
    window.addEventListener('keydown', unlock, true);
    return () => {
      window.removeEventListener('click', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };
  }, [on, running]);

  const switchTo = useCallback((next: boolean): void => {
    store(next);
    setOn(next);
    if (!next) player.current!.stop();
  }, []);

  const offer = useCallback(
    async (lang: Locale): Promise<void> => {
      const list = await fetchVoices();
      if (list) setVoices(list);
      const voice = list?.find((v) => v.lang === lang);
      if (voice) setAsk(voice);
      else notify(t(lang, list ? 'web.voice.none' : 'web.voice.failed'), 'error');
    },
    [notify],
  );

  /** On, with a word to prove it: heard means the speaker works. */
  const start = useCallback(
    async (lang: Locale): Promise<void> => {
      const got = live.current.here ?? (await load(lang));
      if (got === null) return notify(t(lang, 'web.voice.failed'), 'error');
      if (got.clips === 'missing') return offer(lang);
      switchTo(true);
      player.current!.say({ key: 'on' });
      if (silentModeMutes()) notify(t(lang, 'web.voice.silentMode'), 'info');
    },
    [load, notify, offer, switchTo],
  );

  const press = useCallback((): void => {
    if (status === 'on') return switchTo(false);
    player.current!.unlock(); // now, inside the tap; what follows waits for the server
    void start(locale);
  }, [status, locale, start, switchTo]);

  const change = useCallback(
    async (lang: string, method: 'PUT' | 'DELETE'): Promise<boolean> => {
      if (busyRef.current) return false;
      busyRef.current = true;
      setBusy(lang);
      const list = await changeVoice(lang, method);
      busyRef.current = false;
      setBusy(null);
      if (list === null) {
        notify(t(live.current.locale, method === 'PUT' ? 'web.voice.downloadFailed' : 'web.voice.failed'), 'error');
        return false;
      }
      setVoices(list);
      setLoaded((l) => (l?.lang === lang ? null : l)); // read again when it is needed
      return true;
    },
    [notify],
  );

  const answer = useCallback(
    (download: boolean): void => {
      if (!download || ask === null) return setAsk(null);
      player.current!.unlock();
      void change(ask.lang, 'PUT').then((ok) => {
        if (!ok) return; // the question stays, to try again
        setAsk(null);
        live.current.here = null; // the render that forgets `missing` may not have run yet
        if (live.current.locale === ask.lang) void start(live.current.locale);
      });
    },
    [ask, change, start],
  );

  const refresh = useCallback((): void => {
    void fetchVoices().then((list) => list && setVoices(list));
  }, []);

  return { status, press, ask, answer, voices, busy, refresh, change: (lang, method) => void change(lang, method) };
}
