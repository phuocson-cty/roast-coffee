import { expect, test } from 'vitest';
import { crc16, parseReply, readRequest } from '@roast/drivers';

// Frames from fixtures/bc30m1-idle-capture.log (a Bacco BC30M1, idle).
const hex = (s: string) => Buffer.from(s.replace(/ /g, ''), 'hex');
const SLAVE3 = hex('03 03 14 00 1a 00 e6 00 e6 00 00 00 00 03 e8 03 e8 00 00 00 01 00 01 4f 09');

test('crc16 matches the captured request, sent low byte first', () => {
  expect(crc16(hex('03 03 00 00 00 0a'))).toBe(0x2fc4);
});

test('readRequest builds the captured request', () => {
  expect(readRequest(3, 3, 0, 10)).toEqual(hex('03 03 00 00 00 0a c4 2f'));
  expect(readRequest(1, 4, 0, 1)).toEqual(hex('01 04 00 00 00 01 31 ca'));
});

test('readRequest refuses anything but a read', () => {
  for (const [slave, fc, start, count] of [[3, 6, 0, 1], [3, 16, 0, 1], [0, 3, 0, 1], [248, 3, 0, 1], [3, 3, 0, 126], [3, 3, 0, 0], [3, 3, 65535, 2]]) {
    expect(() => readRequest(slave!, fc as 3, start!, count!)).toThrow(RangeError);
  }
});

test('readRequest accepts no function code but 3 and 4, and no slave but 1 to 247', () => {
  const accepted = (slave: number, fc: number) => {
    try {
      readRequest(slave, fc as 3, 0, 1);
      return true;
    } catch {
      return false;
    }
  };
  const codes = Array.from({ length: 512 }, (_, i) => i - 256);
  expect(codes.filter((fc) => accepted(1, fc))).toEqual([3, 4]);
  expect(codes.filter((slave) => accepted(slave, 3))).toEqual(Array.from({ length: 247 }, (_, i) => i + 1));
});

test('readRequest refuses values that are not whole numbers', () => {
  for (const [slave, fc, start, count] of [[1.5, 3, 0, 1], [NaN, 3, 0, 1], [1, 3.5, 0, 1], ['1', 3, 0, 1], [1, '3', 0, 1], [1, 3, -1, 1], [1, 3, 0.5, 1], [1, 3, 65536, 1], [1, 3, 0, 1.5], [1, 3, 0, NaN]]) {
    expect(() => readRequest(slave as number, fc as 3, start as number, count as number)).toThrow(RangeError);
  }
});

test('readRequest accepts the limits', () => {
  expect(readRequest(247, 4, 65535, 1).subarray(0, 6)).toEqual(hex('f7 04 ff ff 00 01'));
  expect(readRequest(1, 3, 65411, 125).subarray(0, 6)).toEqual(hex('01 03 ff 83 00 7d'));
});

test('parseReply decodes the captured reply', () => {
  expect(parseReply(SLAVE3, 3, 3, 10)).toEqual({ kind: 'ok', registers: [26, 230, 230, 0, 0, 1000, 1000, 0, 1, 1] });
});

test('parseReply reads an exception', () => {
  expect(parseReply(hex('01 83 02 c0 f1'), 1, 3, 10)).toEqual({ kind: 'exception', code: 2 });
});

test('parseReply ignores bytes after a whole reply', () => {
  // As captured: a stray byte follows the exception, and a whole data reply is followed by one here.
  expect(parseReply(hex('01 84 01 82 c0 c0'), 1, 4, 1)).toEqual({ kind: 'exception', code: 1 });
  expect(parseReply(Buffer.concat([SLAVE3, hex('00')]), 3, 3, 10).kind).toBe('ok');
});

test('parseReply rejects the corrupted address byte, a bad CRC and another slave', () => {
  expect(parseReply(hex('0b 83 02 c0 f1'), 1, 3, 10).kind).toBe('invalid');
  expect(parseReply(Buffer.concat([SLAVE3.subarray(0, -1), hex('00')]), 3, 3, 10).kind).toBe('invalid');
  expect(parseReply(SLAVE3, 4, 3, 10).kind).toBe('invalid');
});

test('parseReply rejects another function and another length', () => {
  expect(parseReply(SLAVE3, 3, 4, 10).kind).toBe('invalid');
  expect(parseReply(hex('03 84 01 23 00'), 3, 3, 10).kind).toBe('invalid');
  expect(parseReply(SLAVE3, 3, 3, 9).kind).toBe('invalid');
  expect(parseReply(hex('03 03 02 00 1a 40 4f'), 3, 3, 10).kind).toBe('invalid');
});

test('parseReply waits for the rest of a reply', () => {
  for (let length = 0; length < SLAVE3.length; length++) {
    expect(parseReply(SLAVE3.subarray(0, length), 3, 3, 10).kind).toBe('incomplete');
  }
});
