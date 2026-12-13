import type { Reading } from '@roast/core';
import type { RegisterRef } from '../controllers.js';
import type { RoasterDriver } from '../driver.js';
import type { MachineProfile } from '../profile.js';
import { type ModbusLink, readRegisters } from './client.js';
import { decodeValue, registerWidth } from './decode.js';
import type { ReadFunction } from './frame.js';
import type { ModbusChannel, ModbusProfile } from './profile.js';
import { openSerialLink } from './serial-link.js';

export type OpenLink = (port: string, serial: ModbusProfile['serial']) => Promise<ModbusLink>;

/** Silence that ends a reply: several character times at 9600, with room for how USB hands bytes over. */
const QUIET_MS = 10;
/** A VX takes 48 to 54 ms to answer 12 registers at 9600: a request with less time left than this gets no answer. */
const REPLY_MS = 60;
const MAX_BLOCK = 125;

/** One request: `count` registers from `start`. */
interface Block {
  slave: number;
  fc: ReadFunction;
  start: number;
  count: number;
}
type Reply = Block & { registers: number[] };

interface Session {
  link: ModbusLink;
  channels: ModbusChannel[];
  blocks: Block[];
  /** The blocks whose controller replied the last time it was asked: a miss from one of them gets one more try. */
  answering: Set<Block>;
  /** A write or flush that outlived its read. It may yet go out, so nothing is sent while it is pending. */
  pending?: Promise<void>;
}

/** The register ranges a channel needs, as [first, past the last]. */
function spans({ value, decimals, status }: ModbusChannel): Array<[number, number]> {
  const refs = decimals ? [value, decimals] : [value];
  const needed = refs.map((r): [number, number] => [r.register, r.register + registerWidth(r.type)]);
  if (status) needed.push([status.register, status.register + 1]);
  return needed;
}

/** As few blocks as hold every range, per slave and function code. A range is never split between two. */
function planBlocks(channels: ModbusChannel[]): Block[] {
  const groups = new Map<string, { slave: number; fc: ReadFunction; needed: Array<[number, number]> }>();
  for (const channel of channels) {
    const { slave, functionCode: fc } = channel;
    const group = groups.get(`${slave}/${fc}`) ?? { slave, fc, needed: [] };
    group.needed.push(...spans(channel));
    groups.set(`${slave}/${fc}`, group);
  }
  return [...groups.values()].flatMap(({ slave, fc, needed }) => {
    const blocks: Block[] = [];
    for (const [start, end] of needed.sort((a, b) => a[0] - b[0])) {
      const block = blocks.at(-1);
      if (block && end - block.start <= MAX_BLOCK) block.count = Math.max(block.count, end - block.start);
      else blocks.push({ slave, fc, start, count: end - start });
    }
    return blocks;
  });
}

/** The channel's temperature, or null when there is no reading to trust. */
function channelValue(channel: ModbusChannel, replies: Reply[]): number | null {
  const { slave, functionCode, value, decimals, status, scale, invalidValues, range } = channel;
  const words = (register: number, width: number): number[] | null => {
    const found = replies.find(
      (r) => r.slave === slave && r.fc === functionCode && r.start <= register && register + width <= r.start + r.count,
    );
    return found ? found.registers.slice(register - found.start, register - found.start + width) : null;
  };
  const decode = ({ register, type, wordOrder }: RegisterRef): number | null => {
    const found = words(register, registerWidth(type));
    return found && decodeValue(found, type, wordOrder);
  };

  if (status) {
    const bits = words(status.register, 1);
    if (!bits || bits[0]! & status.faultMask) return null;
  }
  const raw = decode(value);
  if (raw === null || invalidValues.includes(raw)) return null;
  let scaled = raw * scale;
  if (decimals) {
    const places = decode(decimals);
    if (places === null || ![0, 1, 2, 3].includes(places)) return null;
    scaled = raw / 10 ** places;
  }
  const rounded = Math.round(scaled * 100) / 100;
  // Written so that NaN, which compares false both ways, is dropped too.
  return rounded >= range[0] && rounded <= range[1] ? rounded : null;
}

function toReading(channels: ModbusChannel[], replies: Reply[]): Reading {
  let bt: number | null = null;
  let et: number | null = null;
  const others: Array<[string, number | null]> = [];
  for (const channel of channels) {
    const value = channelValue(channel, replies);
    if (channel.name === 'BT') bt = value;
    else if (channel.name === 'ET') et = value;
    else others.push([channel.name, value]);
  }
  return { bt, et, ...(others.length > 0 && { extra: Object.fromEntries(others) }) };
}

/** Waits for the line to be quiet, dropping what arrives, so that no request goes out over a reply still on its way. */
async function waitForQuiet(link: ModbusLink, left: () => number): Promise<void> {
  while (left() > 0) {
    if ((await link.receive(Math.min(QUIET_MS, left()))) === null) return;
  }
}

const notResponding = () => new Error('modbus-rtu: serial port not responding');

/** The link for one read: a write or flush that has not settled by the deadline fails the port. */
function bounded(session: Session, left: () => number): ModbusLink {
  const { link } = session;
  const inTime = async (work: Promise<void>) => {
    let timer: NodeJS.Timeout | undefined;
    const late = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => {
        session.pending = work;
        const settled = () => {
          if (session.pending === work) delete session.pending;
        };
        work.then(settled, settled);
        reject(notResponding());
      }, Math.max(left(), 0));
    });
    try {
      await Promise.race([work, late]);
    } finally {
      clearTimeout(timer);
    }
  };
  return {
    flush: () => inTime(link.flush()),
    write: (frame) => inTime(link.write(frame)),
    receive: (ms) => link.receive(ms),
    close: () => link.close(),
  };
}

/** Reads a roaster's temperature controllers over Modbus RTU. It can only ever send read requests. */
export class ModbusRtuDriver implements RoasterDriver {
  readonly kind = 'modbus-rtu';
  private session: Session | null = null;
  /** Counts closes, so that an open that finishes after one knows its link is not wanted. */
  private closes = 0;
  private readonly requestTimeoutMs: number;
  private readonly deadlineMs: number;
  private readonly now: () => number;

  constructor(
    private readonly openLink: OpenLink = openSerialLink,
    opts: { requestTimeoutMs?: number; deadlineMs?: number; now?: () => number } = {},
  ) {
    this.requestTimeoutMs = opts.requestTimeoutMs ?? 150;
    this.deadlineMs = opts.deadlineMs ?? 650; // the sampler gives a read 800 ms
    this.now = opts.now ?? (() => performance.now());
  }

  async open(profile: MachineProfile, port: string): Promise<void> {
    const { serial, channels } = profile as ModbusProfile;
    if (!serial) throw new Error(`modbus-rtu: profile ${profile.id} has no serial settings`);
    await this.close().catch(() => {});
    const closes = this.closes;
    const link = await this.openLink(port, serial);
    if (closes !== this.closes) return link.close();
    this.session = { link, channels, blocks: planBlocks(channels), answering: new Set() };
  }

  async read(): Promise<Reading> {
    const session = this.session;
    if (!session) throw new Error('modbus-rtu: not open');
    if (session.pending) throw notResponding();
    const deadline = this.now() + this.deadlineMs;
    const left = () => deadline - this.now();
    const link = bounded(session, left);
    // A request begun any later could only fail its write against the deadline, and lose what has been read.
    const leastLeft = Math.min(REPLY_MS, this.requestTimeoutMs);
    const replies: Reply[] = [];
    let answered = false;
    /** One request. True when the controller replied, false when it did not, null with no time left to ask. */
    const ask = async (block: Block): Promise<boolean | 'garbled' | null> => {
      await waitForQuiet(link, left);
      if (left() < leastLeft) return null; // as good as past the deadline
      const result = await readRegisters(link, block, Math.min(this.requestTimeoutMs, left()), this.now);
      if (result.kind === 'invalid') return 'garbled';
      if (result.kind === 'silent') return false;
      if (result.kind === 'ok') replies.push({ ...block, registers: result.registers });
      answered = true;
      session.answering.add(block);
      return true;
    };
    const missed: Block[] = [];
    for (const block of session.blocks) {
      let got = await ask(block);
      if (got === 'garbled') got = await ask(block); // a reply that failed its checks is asked for again at once
      if ((got === false || got === 'garbled') && session.answering.has(block)) missed.push(block);
    }
    // The bus loses a frame now and then. A controller that was answering is asked once more, after all the others have had
    // their turn, so the retry never takes another's time. One that has really stopped costs this only once.
    for (const block of missed) {
      session.answering.delete(block);
      await ask(block);
    }
    if (!answered) throw new Error('modbus-rtu: no controller answered');
    return toReading(session.channels, replies);
  }

  async close(): Promise<void> {
    this.closes++;
    const session = this.session;
    this.session = null;
    await session?.link.close();
  }
}
