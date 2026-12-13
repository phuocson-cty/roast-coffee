import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUILTIN_CONTROLLERS_DIR, type ControllerType, loadControllers, readControllerFile } from './controllers.js';
import type { MachineProfile } from './profile.js';
import { parseProfile } from './registry.js';
import { readYaml, yamlFiles } from './yaml-files.js';

function readProfileFile(dir: string, file: string, controllers: ControllerType[]): MachineProfile {
  return readYaml(dir, file, 'machine profile', (data) => parseProfile(data, controllers));
}

/** Absolute path of the machine profiles shipped with this package. */
export const BUILTIN_MACHINES_DIR = fileURLToPath(new URL('../machines', import.meta.url));

/** Loads every *.yaml / *.yml profile in `dir` (missing dir → []). Throws naming the offending file. */
export function loadProfiles(dir: string, controllers = loadControllers(BUILTIN_CONTROLLERS_DIR)): MachineProfile[] {
  return yamlFiles(dir).map((file) => readProfileFile(dir, file, controllers));
}

/** Appends each good user file in `dir` to `into`. A bad one, or one reusing an id, becomes a warning instead. */
function addUserFiles<T extends { id: string }>(
  dir: string,
  into: T[],
  read: (dir: string, file: string) => T,
  warnings: string[],
): void {
  try {
    for (const file of yamlFiles(dir)) {
      try {
        const item = read(dir, file);
        if (into.some((other) => other.id === item.id)) warnings.push(`skipped ${join(dir, file)}: id "${item.id}" is already used`);
        else into.push(item);
      } catch (err) {
        warnings.push((err as Error).message);
      }
    }
  } catch (err) {
    warnings.push(`cannot read folder ${dir}: ${(err as Error).message}`);
  }
}

/**
 * The built-in machines plus the user's own, for the daemon: a bad user file is skipped with a warning naming it,
 * never an error. A bad built-in file still throws.
 */
export function loadMachines(userDirs?: { machines: string; controllers: string }): { profiles: MachineProfile[]; warnings: string[] } {
  const controllers = loadControllers(BUILTIN_CONTROLLERS_DIR);
  const profiles = loadProfiles(BUILTIN_MACHINES_DIR, controllers);
  const warnings: string[] = [];
  if (userDirs) {
    addUserFiles(userDirs.controllers, controllers, readControllerFile, warnings);
    addUserFiles(userDirs.machines, profiles, (dir, file) => readProfileFile(dir, file, controllers), warnings);
  }
  return { profiles, warnings };
}
