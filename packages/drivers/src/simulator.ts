import type { Reading } from '@roast/core';
import { z } from 'zod';
import type { RoasterDriver } from './driver.js';
import { channelShape, checkChannelNames, type MachineProfile, profileShape } from './profile.js';
import { check } from './yaml-files.js';

export interface SimulatorProfile extends MachineProfile {
  simulator?: { seed: number };
}

const schema = z
  .object({ ...profileShape, channels: z.array(z.object(channelShape)), simulator: z.object({ seed: z.number().int() }).optional() })
  .superRefine(checkChannelNames);

export const parseSimulatorProfile = (data: unknown): SimulatorProfile => check(schema, data);

const PREHEAT = { bt: 200, et: 230 };

/**
 * Noise-free demo roast curve. `null` = preheated drum waiting for a charge.
 * BT = bean heating (1 - e^(-s/230)) plus the hot probe cooling (e^(-s/54)):
 * TP ≈ 91 °C near 100 s, 150 °C near 300 s, FC region ≈ 195 °C at 570 s, ≈ 205 °C at 720 s.
 */
export function simulatedCurve(secondsSinceCharge: number | null): { bt: number; et: number } {
  if (secondsSinceCharge === null) return { ...PREHEAT };
  const s = Math.max(0, secondsSinceCharge);
  const beans = -34.6 + 250.7 * (1 - Math.exp(-s / 230));
  const probe = 235 * Math.exp(-s / 54.4);
  return { bt: beans + probe, et: 240 - 50 * Math.exp(-s / 250) };
}

/** Deterministic PRNG (mulberry32) so simulated runs are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NOISE_C = 0.3;
const round1 = (v: number) => Math.round(v * 10) / 10;

export class SimulatorDriver implements RoasterDriver {
  readonly kind = 'simulator';
  private chargeAt: number | null = null;
  private rand: () => number = mulberry32(42);

  constructor(private readonly now: () => number = Date.now) {}

  async open(profile: MachineProfile, _port: string): Promise<void> {
    this.rand = mulberry32((profile as SimulatorProfile).simulator?.seed ?? 42);
  }

  async read(): Promise<Reading> {
    const s = this.chargeAt === null ? null : (this.now() - this.chargeAt) / 1000;
    const c = simulatedCurve(s);
    const noise = () => (this.rand() * 2 - 1) * NOISE_C;
    const clamp = (v: number, base: number) => Math.min(base + NOISE_C, Math.max(base - NOISE_C, v));
    const bt = clamp(round1(c.bt + noise()), c.bt);
    return { bt, et: clamp(round1(c.et + noise()), c.et), extra: { CT: round1(0.72 * bt) } };
  }

  async close(): Promise<void> {}

  onSessionEvent(type: 'CHARGE' | 'DROP' | 'ABORT', atMs: number): void {
    this.chargeAt = type === 'CHARGE' ? atMs : null;
  }
}
