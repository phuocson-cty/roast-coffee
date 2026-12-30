/** The voices on the Pi, over the web server's `/api/voices` (apps/roast-web/src/voiceRoutes.ts). */

export type VoiceInfo = { lang: string; bytes: number; installed: boolean };
/** Clip name → its MP3 in base64. */
export type Clips = Readonly<Record<string, string>>;

type Fetch = typeof fetch;

async function listFrom(res: Response): Promise<VoiceInfo[] | null> {
  if (!res.ok) return null;
  const body = (await res.json()) as { voices?: VoiceInfo[] };
  return Array.isArray(body.voices) ? body.voices : null;
}

/** Every voice on offer; null when the server cannot be asked. */
export async function fetchVoices(f: Fetch = fetch): Promise<VoiceInfo[] | null> {
  try {
    return await listFrom(await f('/api/voices', { cache: 'no-store' }));
  } catch {
    return null;
  }
}

/** Downloads a voice to the Pi, or removes it. The voices as they are then; null when it failed. */
export async function changeVoice(lang: string, method: 'PUT' | 'DELETE', f: Fetch = fetch): Promise<VoiceInfo[] | null> {
  try {
    return await listFrom(await f(`/api/voices/${encodeURIComponent(lang)}`, { method }));
  } catch {
    return null;
  }
}

/** The clips of a voice; `missing`: it is not on the Pi (or there is none in this language); null: the server cannot be asked. */
export async function fetchClips(lang: string, f: Fetch = fetch): Promise<Clips | 'missing' | null> {
  try {
    const res = await f(`/api/voices/${encodeURIComponent(lang)}/clips`);
    if (res.status === 404) return 'missing';
    if (!res.ok) return null;
    const body = (await res.json()) as { clips?: Clips };
    return typeof body.clips === 'object' && body.clips !== null ? body.clips : null;
  } catch {
    return null;
  }
}

/** The size in megabytes as shown, at least 0.1. */
export const megabytes = (bytes: number): number => Math.max(0.1, bytes / 1_000_000);
