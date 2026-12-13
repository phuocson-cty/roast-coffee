import { expect, test } from 'vitest';
import { LineDecoder, LineTooLongError, encode } from '@roast/protocol';

test('LineDecoder splits across chunks and keeps the remainder', () => {
  const d = new LineDecoder();
  expect(d.push('{"a":1}\n{"b"')).toEqual(['{"a":1}']);
  expect(d.push(':2}\n')).toEqual(['{"b":2}']);
});

test('LineDecoder handles Buffers, several lines per chunk and blank lines', () => {
  const d = new LineDecoder();
  expect(d.push(Buffer.from('a\n\nb\nc'))).toEqual(['a', 'b']);
  expect(d.push('\n')).toEqual(['c']);
});

test('LineDecoder throws LineTooLongError past the limit without a newline', () => {
  expect(() => new LineDecoder(10).push('x'.repeat(11))).toThrow(LineTooLongError);
});

test('encode ends with newline', () => {
  expect(encode({ type: 'error', code: 'BAD_REQUEST', message: 'x' }).endsWith('\n')).toBe(true);
});

test('LineDecoder keeps a UTF-8 character split across chunks intact', () => {
  const bytes = Buffer.from('{"text":"vàng đều"}\n', 'utf8');
  const cut = Buffer.from('{"text":"vàng ').length + 1;
  const d = new LineDecoder();
  const out = [...d.push(bytes.subarray(0, cut)), ...d.push(bytes.subarray(cut))];
  expect(out).toEqual(['{"text":"vàng đều"}']);
});

test('LineDecoder also rejects a complete line that is too long', () => {
  expect(() => new LineDecoder(10).push('x'.repeat(11) + '\n')).toThrow(LineTooLongError);
});
