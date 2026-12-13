import { crc16, type ModbusLink } from '@roast/drivers';

/** `body` followed by its CRC, low byte first. */
export function framed(body: number[]): Buffer {
  const crc = crc16(Uint8Array.from(body));
  return Buffer.from([...body, crc & 0xff, crc >> 8]);
}

/** Bytes not sent yet: they arrive `after` ms after what went before them, and `flush` cannot drop them. */
export type Late = { after: number; bytes: Buffer };

/**
 * A serial bus with Modbus controllers on it, in virtual time: `now` advances only when `receive`
 * has nothing to give. It throws on any frame that is not a well-formed read.
 */
export class FakeBus implements ModbusLink {
  /** Register table (from address 0) of each slave that answers. */
  readonly slaves: Map<number, number[]>;
  readonly written: Buffer[] = [];
  flushes = 0;
  /** Requests written while bytes were still arriving. */
  collisions = 0;
  /** The port is unplugged: `write` and `receive` reject. */
  gone = false;
  private time = 0;
  private pending: Buffer[] = [];
  private wire: Array<{ at: number; bytes: Buffer }> = [];
  private readonly scripted = new Map<number, Array<Array<Buffer | Late>>>();

  constructor(slaves: Record<number, number[]> = {}) {
    this.slaves = new Map(Object.entries(slaves).map(([id, registers]) => [Number(id), registers]));
  }

  readonly now = (): number => this.time;

  /** Raw chunks to answer the next request to `slave` with, in place of its register table. */
  script(slave: number, ...chunks: Array<Buffer | Late>): void {
    const queue = this.scripted.get(slave) ?? [];
    queue.push(chunks);
    this.scripted.set(slave, queue);
  }

  /** Bytes that reach the receive buffer without being asked for. */
  arrive(chunk: Buffer): void {
    this.pending.push(chunk);
  }

  async flush(): Promise<void> {
    this.flushes++;
    this.pending = [];
    this.wire = this.wire.filter(({ at }) => at > this.time);
  }

  async write(frame: Buffer): Promise<void> {
    if (this.gone) throw new Error('port gone');
    this.written.push(Buffer.from(frame));
    if (this.wire.some(({ at }) => at > this.time)) this.collisions++;
    const slave = frame[0]!;
    const fc = frame[1]!;
    const isRead =
      frame.length === 8 && slave >= 1 && slave <= 247 && (fc === 3 || fc === 4) && frame.readUInt16LE(6) === crc16(frame.subarray(0, 6));
    if (!isRead) throw new Error(`not a read request: ${frame.toString('hex')}`);
    const reply = this.scripted.get(slave)?.shift() ?? this.fromTable(slave, fc, frame.readUInt16BE(2), frame.readUInt16BE(4));
    let at = this.time;
    for (const chunk of reply) {
      if (Buffer.isBuffer(chunk)) this.pending.push(chunk);
      else this.wire.push({ at: (at += chunk.after), bytes: chunk.bytes });
    }
  }

  async receive(ms: number): Promise<Buffer | null> {
    if (this.gone) throw new Error('port gone');
    const chunk = this.pending.shift();
    if (chunk) return chunk;
    const next = this.wire[0];
    if (next && next.at <= this.time + ms) {
      this.wire.shift();
      this.time = Math.max(this.time, next.at);
      return next.bytes;
    }
    this.time += ms;
    return null;
  }

  async close(): Promise<void> {}

  private fromTable(slave: number, fc: number, start: number, count: number): Buffer[] {
    const table = this.slaves.get(slave);
    if (!table) return [];
    if (start + count > table.length) return [framed([slave, fc | 0x80, 2])];
    const words = table.slice(start, start + count).flatMap((w) => [(w >> 8) & 0xff, w & 0xff]);
    return [framed([slave, fc, words.length, ...words])];
  }
}
