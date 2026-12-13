/**
 * Modbus RTU framing, reads only. `readRequest` is the one place a request frame is built, and it can
 * build nothing but "read holding registers" (3) or "read input registers" (4) to one slave.
 */
export type ReadFunction = 3 | 4;

export function crc16(data: Uint8Array): number {
  let crc = 0xffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xa001 : crc >>> 1;
  }
  return crc;
}

const within = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

export function readRequest(slave: number, fc: ReadFunction, start: number, count: number): Buffer {
  // Checked at run time too: the types do not hold for values that come from a profile file.
  if (fc !== 3 && fc !== 4) throw new RangeError(`not a read function: ${fc}`);
  if (!within(slave, 1, 247)) throw new RangeError(`slave out of range: ${slave}`);
  if (!within(count, 1, 125)) throw new RangeError(`register count out of range: ${count}`);
  if (!within(start, 0, 0x10000 - count)) throw new RangeError(`register start out of range: ${start}`);
  const frame = Buffer.alloc(8);
  frame.writeUInt8(slave, 0);
  frame.writeUInt8(fc, 1);
  frame.writeUInt16BE(start, 2);
  frame.writeUInt16BE(count, 4);
  frame.writeUInt16LE(crc16(frame.subarray(0, 6)), 6);
  return frame;
}

export type Reply =
  | { kind: 'ok'; registers: number[] } // unsigned 16-bit words
  | { kind: 'exception'; code: number }
  | { kind: 'incomplete' } // fewer bytes than a whole reply
  | { kind: 'invalid' }; // wrong slave, function, length or CRC

/**
 * Reads the reply at the start of `rx`. Bytes after it are ignored: the real bus sometimes
 * appends a stray one.
 */
export function parseReply(rx: Buffer, slave: number, fc: ReadFunction, count: number): Reply {
  if (rx.length >= 1 && rx[0] !== slave) return { kind: 'invalid' };
  if (rx.length >= 2 && rx[1] !== fc && rx[1] !== (fc | 0x80)) return { kind: 'invalid' };
  const exception = rx[1] === (fc | 0x80);
  if (!exception && rx.length >= 3 && rx[2] !== 2 * count) return { kind: 'invalid' };
  const length = exception ? 5 : 5 + 2 * count;
  if (rx.length < length) return { kind: 'incomplete' };
  if (rx.readUInt16LE(length - 2) !== crc16(rx.subarray(0, length - 2))) return { kind: 'invalid' };
  if (exception) return { kind: 'exception', code: rx.readUInt8(2) };
  return { kind: 'ok', registers: Array.from({ length: count }, (_, i) => rx.readUInt16BE(3 + 2 * i)) };
}
