import { parseReply, readRequest, type ReadFunction } from './frame.js';

/** A serial line to Modbus controllers. Only frames from `readRequest` may be written to it. */
export interface ModbusLink {
  flush(): Promise<void>; // discard everything received so far
  write(frame: Buffer): Promise<void>; // rejects when the port is gone
  receive(ms: number): Promise<Buffer | null>; // next bytes, null if none within ms; rejects when the port is gone
  close(): Promise<void>;
}

export type ReadResult =
  | { kind: 'ok'; registers: number[] }
  | { kind: 'exception'; code: number }
  | { kind: 'silent' } // no byte at all
  | { kind: 'invalid' }; // bytes, but no valid reply in time

/** One read: flush, write the request once, collect until a whole reply or the timeout. */
export async function readRegisters(
  link: ModbusLink,
  req: { slave: number; fc: ReadFunction; start: number; count: number },
  timeoutMs: number,
  now: () => number = () => performance.now(), // monotonic: the Pi has no RTC and NTP steps the wall clock
): Promise<ReadResult> {
  const { slave, fc, start, count } = req;
  const request = readRequest(slave, fc, start, count); // throws before the port is touched
  await link.flush();
  await link.write(request);
  const deadline = now() + timeoutMs;
  let rx = Buffer.alloc(0);
  for (let left = timeoutMs; left > 0; left = deadline - now()) {
    const chunk = await link.receive(left);
    if (chunk === null) break;
    rx = Buffer.concat([rx, chunk]);
    const reply = parseReply(rx, slave, fc, count);
    if (reply.kind === 'ok' || reply.kind === 'exception') return reply;
    // A bad reply is only given up on early once as many bytes as a good one have arrived: until
    // then the controller may still be sending, and the next request would collide with it.
    if (rx.length >= 5 + 2 * count) break;
  }
  return { kind: rx.length === 0 ? 'silent' : 'invalid' };
}
