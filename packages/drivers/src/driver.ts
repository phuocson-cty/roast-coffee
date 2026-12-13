import type { Reading } from '@roast/core';
import type { MachineProfile } from './profile.js';

/**
 * A roaster driver reads temperatures from one roaster model. Drivers are strictly
 * read-only: they must never write to the roaster's controller.
 */
export interface RoasterDriver {
  readonly kind: string;
  open(profile: MachineProfile, port: string): Promise<void>;
  /** One sample; throws on I/O failure. */
  read(): Promise<Reading>;
  close(): Promise<void>;
  /** Optional hook; real drivers ignore it. The simulator uses it to follow the roast. */
  onSessionEvent?(type: 'CHARGE' | 'DROP' | 'ABORT', atMs: number): void;
}
