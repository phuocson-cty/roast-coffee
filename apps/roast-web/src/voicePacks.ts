import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

/** One downloadable voice: a gzipped JSON file, `{ clips: { <name>: <mp3 in base64> } }`, made with tools/voices. */
export interface VoicePack {
  bytes: number;
  sha256: string;
}

export const VOICES_URL = 'https://github.com/phuocson-cty/roast-coffee/releases/download/voices-1';

/** The voices this version can speak with, by language. A new or remade voice changes its entry here (tools/voices/README.md). */
export const VOICE_PACKS: Readonly<Record<string, VoicePack>> = {
  vi: { bytes: 1247824, sha256: '379e01fe535385197511bda7b3c1475747d4de46b9c4548a89d289467fb5afce' },
  en: { bytes: 1577027, sha256: '9e5a71fb7c200b6a8a045882215d2692a8d10aed2f19b50fe4ff9d74e3b4971d' },
};

const DOWNLOAD_TIMEOUT_MS = 180_000;

export type VoiceInfo = { lang: string; bytes: number; installed: boolean };

export interface VoiceStoreOptions {
  dir: string;
  /** Where the packs are downloaded from: `<url>/voice-<lang>.json.gz`. */
  url: string;
  packs?: Readonly<Record<string, VoicePack>>;
  timeoutMs?: number;
}

/**
 * The voices kept on this machine. None comes with the app: each language is downloaded when someone asks for it, and is
 * used only when it is exactly the file this version names. A language that is not in the catalog is `undefined` everywhere.
 */
export class VoiceStore {
  private readonly packs: Readonly<Record<string, VoicePack>>;
  private readonly running = new Map<string, Promise<void>>();

  constructor(private readonly opts: VoiceStoreOptions) {
    this.packs = opts.packs ?? VOICE_PACKS;
  }

  pack(lang: string): VoicePack | undefined {
    return Object.hasOwn(this.packs, lang) ? this.packs[lang] : undefined;
  }

  async list(): Promise<VoiceInfo[]> {
    return Promise.all(
      Object.entries(this.packs).map(async ([lang, { bytes }]) => {
        const info = await stat(this.file(lang)).catch(() => null);
        return { lang, bytes, installed: info?.size === bytes };
      }),
    );
  }

  /** The stored file, or null when the voice is not on this machine. */
  read(lang: string): Promise<Buffer | null> {
    return readFile(this.file(lang)).catch(() => null);
  }

  /** Downloads the voice. Two requests for one language share a download. Rejects when it cannot be fetched whole. */
  install(lang: string): Promise<void> {
    let run = this.running.get(lang);
    if (!run) {
      run = this.download(lang).finally(() => this.running.delete(lang));
      this.running.set(lang, run);
    }
    return run;
  }

  async remove(lang: string): Promise<void> {
    await this.running.get(lang)?.catch(() => {});
    for (const name of await readdir(this.opts.dir).catch(() => [])) {
      if (name.startsWith(`${lang}-`)) await rm(join(this.opts.dir, name), { force: true });
    }
  }

  /** The hash is in the name: a voice left by another version of the app is not taken for this one's. */
  private file(lang: string): string {
    return join(this.opts.dir, `${lang}-${this.packs[lang]!.sha256.slice(0, 16)}.json.gz`);
  }

  private async download(lang: string): Promise<void> {
    const { bytes, sha256 } = this.packs[lang]!;
    const res = await fetch(`${this.opts.url}/voice-${lang}.json.gz`, { signal: AbortSignal.timeout(this.opts.timeoutMs ?? DOWNLOAD_TIMEOUT_MS) });
    if (!res.ok || !res.body) throw new Error(`the server answered ${res.status}`);
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of res.body) {
      size += chunk.length;
      if (size > bytes) break; // not the file we want: do not read on
      chunks.push(chunk);
    }
    const body = Buffer.concat(chunks);
    if (size !== bytes || createHash('sha256').update(body).digest('hex') !== sha256) throw new Error('the file is not the expected one');
    await mkdir(this.opts.dir, { recursive: true });
    const file = this.file(lang);
    await writeFile(`${file}.tmp`, body);
    await rename(`${file}.tmp`, file); // a power cut leaves no half file under the real name
    for (const name of await readdir(this.opts.dir)) {
      if (name.startsWith(`${lang}-`) && join(this.opts.dir, name) !== file) await rm(join(this.opts.dir, name), { force: true });
    }
  }
}
