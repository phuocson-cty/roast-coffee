#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { userInfo } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { formatElapsed, type MarkType } from '@roast/core';
import { loadMachines } from '@roast/drivers';
import {
  defaultSocketPath,
  describeConnectError,
  RoastdClient,
  type Command,
  type ServerMessage,
  type Snapshot,
} from '@roast/protocol';
import { localDateParts, runBackup } from './backup.js';
import { systemClock } from './clock.js';
import { loadConfig, loadConfigWithWarnings } from './config.js';
import { isClockSynced, Roastd } from './daemon.js';
import { defaultConfigPath } from './paths.js';
import { batchTitle, writeBatchFiles } from '@roast/export';
import { isRoastdRunning, startServer, type ServerHandle } from './server.js';
import { resolveMachine } from './startup.js';
import { Store } from './store.js';

export type CliCommand =
  | { kind: 'run' }
  | { kind: 'status'; json: boolean }
  | { kind: 'watch' }
  | { kind: 'ctl'; body: Command }
  | { kind: 'ctl-start'; lot?: string; weightKg?: number }
  | { kind: 'export'; batchId: string }
  | { kind: 'backup' }
  | { kind: 'data-dir' }
  | { kind: 'help' }
  | { kind: 'error'; message: string };

type TickMsg = Extract<ServerMessage, { type: 'tick' }>;

export const HELP = `roastd: coffee roast logger daemon

  roastd run                       run the daemon (systemd does this)
  roastd status [--json]           show daemon state
  roastd watch                     print one line per reading
  roastd ctl start [--lot X] [--weight KG]
  roastd ctl mark tp|dry|fc|sc
  roastd ctl drop | abort | dismiss
  roastd ctl note <text…>
  roastd ctl gas [--gas N] [--air N]
  roastd ctl weight <batchId> <kg>
  roastd ctl list
  roastd export <batchId>          write the batch's csv, json and png to the logs folder again
  roastd backup                    back the database up to the backups folder now
  roastd data-dir                  print the folder roastd keeps its data in`;

/** The `start_batch` that `ctl start` sends: what was typed, else what the next Charge would start with (species included, left out when none). */
export function startBatchBody(cmd: { lot?: string; weightKg?: number }, defaults: Snapshot['defaults']): Command {
  return {
    cmd: 'start_batch',
    lot: cmd.lot ?? defaults.lot,
    weightKg: cmd.weightKg ?? defaults.weightKg,
    ...(defaults.species !== null && { species: defaults.species }),
  };
}

const MARKS: Record<string, MarkType> = { tp: 'TP', dry: 'DRY_END', fc: 'FC', sc: 'SC' };
const num = (s: string | undefined): number | undefined => {
  if (s === undefined) return undefined;
  const n = Number(s);
  return Number.isFinite(n) && s.trim() !== '' ? n : Number.NaN;
};
const err = (message: string): CliCommand => ({ kind: 'error', message });

export function parseCli(argv: string[]): CliCommand {
  const [sub, ...rest] = argv;
  try {
    switch (sub) {
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        return { kind: 'help' };
      case 'run':
        return { kind: 'run' };
      case 'data-dir':
        return { kind: 'data-dir' };
      case 'watch':
        return { kind: 'watch' };
      case 'status': {
        const { values } = parseArgs({ args: rest, options: { json: { type: 'boolean' } } });
        return { kind: 'status', json: values.json === true };
      }
      case 'ctl':
        return parseCtl(rest);
      case 'export':
        return rest.length === 1 ? { kind: 'export', batchId: rest[0]! } : err('export needs <batchId>');
      case 'backup':
        return rest.length === 0 ? { kind: 'backup' } : err('backup takes no arguments');
      default:
        return err(`unknown command: ${sub}`);
    }
  } catch (e) {
    return err((e as Error).message);
  }
}

function parseCtl(argv: string[]): CliCommand {
  const [action, ...rest] = argv;
  switch (action) {
    case 'start': {
      const { values } = parseArgs({ args: rest, options: { lot: { type: 'string' }, weight: { type: 'string' } } });
      const weightKg = num(values.weight);
      if (Number.isNaN(weightKg)) return err('--weight must be a number of kg');
      const out: CliCommand = { kind: 'ctl-start' };
      if (values.lot !== undefined) out.lot = values.lot;
      if (weightKg !== undefined) out.weightKg = weightKg;
      return out;
    }
    case 'mark': {
      const event = MARKS[rest[0] ?? ''];
      return event ? { kind: 'ctl', body: { cmd: 'mark', event } } : err('mark needs one of: tp dry fc sc');
    }
    case 'drop':
      return { kind: 'ctl', body: { cmd: 'drop' } };
    case 'abort':
      return { kind: 'ctl', body: { cmd: 'abort' } };
    case 'dismiss':
      return { kind: 'ctl', body: { cmd: 'dismiss_summary' } };
    case 'note': {
      const text = rest.join(' ').trim();
      return text ? { kind: 'ctl', body: { cmd: 'note', text } } : err('note needs some text');
    }
    case 'gas': {
      const { values } = parseArgs({ args: rest, options: { gas: { type: 'string' }, air: { type: 'string' } } });
      const gas = num(values.gas);
      const air = num(values.air);
      if (Number.isNaN(gas) || Number.isNaN(air)) return err('--gas and --air must be numbers');
      if (gas === undefined && air === undefined) return err('gas needs --gas and/or --air');
      const body: Extract<Command, { cmd: 'gas_air' }> = {
        cmd: 'gas_air',
        text: [gas !== undefined ? `gas ${gas}` : '', air !== undefined ? `air ${air}` : ''].filter(Boolean).join(' / '),
      };
      if (gas !== undefined) body.gas = gas;
      if (air !== undefined) body.air = air;
      return { kind: 'ctl', body };
    }
    case 'weight': {
      const [batchId, kgText] = rest;
      const kg = num(kgText);
      if (!batchId || kg === undefined || Number.isNaN(kg)) return err('weight needs <batchId> <kg>');
      return { kind: 'ctl', body: { cmd: 'set_roasted_weight', batchId, kg } };
    }
    case 'list':
      return { kind: 'ctl', body: { cmd: 'list_batches', limit: 20 } };
    default:
      return err(`unknown ctl action: ${action ?? '(none)'}`);
  }
}

const temp = (v: number | null | undefined) => (v === null || v === undefined ? '—' : v.toFixed(1));
const signed = (v: number | null | undefined) => (v === null || v === undefined ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(1)}`);
const clockTime = (ms: number | null) => (ms === null ? 'never' : new Date(ms).toLocaleTimeString('en-GB'));

export function formatStatus(s: Snapshot): string {
  const last = s.batch ? s.samples.at(-1) : s.preview.at(-1);
  const t = s.batch ? s.samples.at(-1)?.t : undefined;
  const lines = [
    `state   ${s.state}  (phase ${s.phase})${t !== undefined ? `  ${formatElapsed(t)}` : ''}`,
    `device  ${s.device.status}  ${s.device.profile} @ ${s.device.port}  (driver ${s.device.driver}, last reading ${clockTime(s.device.lastReadingAt)})`,
    `temps   BT ${temp(last?.bt)}  ET ${temp(last?.et)}  RoR ${signed(last?.ror)}`,
  ];
  if (s.batch) lines.push(`batch   ${s.batch.id}  ${s.batch.lot}  ${s.batch.weightKg} kg  operator ${s.batch.operator}`);
  lines.push(`clock   ${s.clockSynced ? 'synced' : 'CLOCK NOT SYNCED'}`);
  lines.push(`mail    ${s.email.queued} queued`);
  if (!s.setupComplete) lines.push('setup   not complete (open the web page, Settings tab)');
  for (const warning of s.warnings) lines.push(`warning ${warning}`);
  return lines.join('\n');
}

export function formatTick(m: TickMsg): string {
  const t = m.sample.t === null ? '--:--' : formatElapsed(m.sample.t);
  return `${t}  BT ${temp(m.sample.bt)}  ET ${temp(m.sample.et)}  RoR ${signed(m.sample.ror)}  ${m.phase}  [${m.device.status}]`;
}

// ---- runtime ----------------------------------------------------------------------

function socketPath(): string {
  try {
    return loadConfig(defaultConfigPath()).paths.socket;
  } catch {
    return defaultSocketPath();
  }
}

async function connect(): Promise<RoastdClient> {
  const path = socketPath();
  try {
    return await RoastdClient.connect(path, { client: 'roastd-ctl', user: userInfo().username });
  } catch (e) {
    console.error(describeConnectError(e, path));
    process.exit(2);
  }
}

const log = (msg: string) => console.log(`${new Date().toISOString()} ${msg}`);

/** Linux gives each boot an id; elsewhere there is none, and every start counts as a restart of the machine. */
function readBootId(): string | null {
  try {
    return readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim();
  } catch {
    return null;
  }
}

async function run(): Promise<void> {
  const { config, warnings: configWarnings } = loadConfigWithWarnings(defaultConfigPath());
  for (const w of configWarnings) log(`config warning: ${w}`);
  // A bad user file or a profile that is gone must not stop roastd: it starts anyway and the warnings say what is wrong.
  const { dataDir } = config.paths;
  const loaded = loadMachines({ machines: join(dataDir, 'machines'), controllers: join(dataDir, 'controllers') });
  const { profile, driver, warnings: machineWarnings } = resolveMachine(config.machine.profile, loaded, config.machine.port);
  for (const w of machineWarnings) log(`machine warning: ${w}`);
  // Refuse before touching the roaster port or the database: a second daemon must not sample the same port.
  if (await isRoastdRunning(config.paths.socket)) {
    console.error(`roastd is already running (socket ${config.paths.socket})`);
    process.exit(1);
  }
  const store = Store.open(join(config.paths.dataDir, 'roast.db'));
  let shuttingDown = false;
  let server: ServerHandle | null = null;
  const shutdown = async (code: number) => {
    if (shuttingDown) return;
    shuttingDown = true;
    log('roastd stopping');
    await server?.close().catch(() => {});
    await daemon.stop().catch(() => {});
    store.close();
    process.exit(code);
  };
  const daemon = new Roastd({
    config,
    store,
    driver,
    profile,
    clock: systemClock,
    clockSynced: isClockSynced,
    bootId: readBootId,
    requestExit: () => void shutdown(0),
    log,
    configFile: defaultConfigPath(),
    profiles: loaded.profiles,
    warnings: [...configWarnings, ...machineWarnings],
  });
  process.on('SIGTERM', () => void shutdown(0));
  process.on('SIGINT', () => void shutdown(0));
  await daemon.start();
  try {
    server = await startServer(daemon, config.paths.socket);
  } catch (e) {
    console.error((e as Error).message);
    return shutdown(1);
  }
  log(`listening on ${config.paths.socket}`);
}

/** Re-writes one dropped batch's files from the database. Reads it read-only, so it works while roastd runs. */
async function exportBatch(batchId: string): Promise<void> {
  const config = loadConfig(defaultConfigPath());
  const file = join(config.paths.dataDir, 'roast.db');
  let store: Store;
  try {
    store = Store.openReadonly(file);
  } catch (e) {
    console.error(`cannot open the database ${file}: ${(e as Error).message}`);
    process.exit(1);
  }
  try {
    const b = store.getBatch(batchId);
    if (!b) {
      console.error(`no batch ${batchId}`);
      process.exit(1);
    }
    if (b.meta.status !== 'dropped') {
      console.error(`batch ${batchId} is ${b.meta.status}: only a dropped batch is exported`);
      process.exit(1);
    }
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const files = await writeBatchFiles(config.paths.logsDir, b, { timeZone, title: batchTitle(b, timeZone) });
    console.log([files.csv, files.json, files.png].join('\n'));
  } finally {
    store.close();
  }
}

/** Backs the database up now. Reads it read-only, so it works while roastd runs (WAL). */
async function backupNow(): Promise<void> {
  const config = loadConfig(defaultConfigPath());
  const file = join(config.paths.dataDir, 'roast.db');
  let store: Store;
  try {
    store = Store.openReadonly(file);
  } catch (e) {
    console.error(`cannot open the database ${file}: ${(e as Error).message}`);
    process.exit(1);
  }
  try {
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    console.log(await runBackup(store, config.paths.backupsDir, localDateParts(new Date(), timeZone).ymd));
  } catch (e) {
    console.error(`backup failed: ${(e as Error).message}`);
    process.exit(1);
  } finally {
    store.close();
  }
}

async function main(argv: string[]): Promise<void> {
  const cmd = parseCli(argv);
  switch (cmd.kind) {
    case 'help':
      console.log(HELP);
      return;
    case 'error':
      console.error(`${cmd.message}\n\n${HELP}`);
      process.exit(1);
    case 'run':
      return run();
    case 'export':
      return exportBatch(cmd.batchId);
    case 'backup':
      return backupNow();
    case 'data-dir':
      console.log(loadConfig(defaultConfigPath()).paths.dataDir);
      return;
    case 'status': {
      const c = await connect();
      console.log(cmd.json ? JSON.stringify(c.snapshot, null, 2) : formatStatus(c.snapshot));
      c.close();
      return;
    }
    case 'watch': {
      const c = await connect();
      c.on('tick', (m: TickMsg) => console.log(formatTick(m)));
      c.on('event', (m: Extract<ServerMessage, { type: 'event' }>) =>
        console.log(`  ▸ ${m.event.type} at ${formatElapsed(m.event.t)} (${m.event.source})`),
      );
      c.on('close', () => process.exit(1));
      return;
    }
    case 'ctl-start':
    case 'ctl': {
      const c = await connect();
      const body: Command = cmd.kind === 'ctl' ? cmd.body : startBatchBody(cmd, c.snapshot.defaults);
      const r = await c.send(body);
      c.close();
      if (!r.ok) {
        console.error(`error ${r.code}: ${r.message}`);
        process.exit(1);
      }
      if (r.value !== undefined && r.value !== null) console.log(JSON.stringify(r.value, null, 2));
      return;
    }
  }
}

const invokedDirectly = (() => {
  try {
    return process.argv[1] !== undefined && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main(process.argv.slice(2)).catch((e: unknown) => {
    console.error((e as Error).stack ?? String(e));
    process.exit(1);
  });
}
