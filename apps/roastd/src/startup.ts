import { createDriver, needsPort, type MachineProfile, type RoasterDriver } from '@roast/drivers';
import { SIM_PORT } from './config.js';

/** Stands in for a driver that could not be made: nothing is opened, so no port is touched and every reading is empty. */
function missingDriver(profileId: string): RoasterDriver {
  const reject = () => Promise.reject(new Error(`machine profile "${profileId}" cannot be loaded`));
  return { kind: 'missing', open: reject, read: reject, close: () => Promise.resolve() };
}

/**
 * The selected profile and its driver. When the profile did not load, or names a driver roastd does not have, the daemon
 * still starts, on a stand-in that reads nothing, and the added warning says why: the user can then choose another profile.
 */
export function resolveMachine(
  profileId: string,
  loaded: { profiles: MachineProfile[]; warnings: string[] },
  port?: string,
): { profile: MachineProfile; driver: RoasterDriver; warnings: string[] } {
  const profile = loaded.profiles.find((p) => p.id === profileId);
  if (profile) {
    try {
      const driver = createDriver(profile.driver);
      const warnings = [...loaded.warnings];
      if (needsPort(profile.driver) && port === SIM_PORT) {
        warnings.push(`machine.port is "${SIM_PORT}", the simulator's: choose the port ${profileId} is plugged into`);
      }
      return { profile, driver, warnings };
    } catch {
      // an unknown driver kind: the same as a profile that is not there
    }
  }
  return {
    profile: { id: profileId, name: profileId, manufacturer: '', driver: 'missing', channels: [] },
    driver: missingDriver(profileId),
    warnings: [...loaded.warnings, `machine profile "${profileId}" cannot be loaded; roastd is not reading the roaster`],
  };
}
