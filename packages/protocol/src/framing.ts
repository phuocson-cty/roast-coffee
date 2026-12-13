import { StringDecoder } from 'node:string_decoder';
import type { ClientMessage, ServerMessage } from './messages.js';

export const MAX_LINE_BYTES = 65536;

export class LineTooLongError extends Error {
  constructor(max: number) {
    super(`line longer than ${max} bytes`);
    this.name = 'LineTooLongError';
  }
}

/** Newline-delimited JSON: one message per line. */
export function encode(msg: ClientMessage | ServerMessage): string {
  return JSON.stringify(msg) + '\n';
}

/** Splits a byte stream into lines; blank lines are dropped. Throws when an unterminated line exceeds maxBytes. */
export class LineDecoder {
  private buf = '';
  private readonly utf8 = new StringDecoder('utf8');

  constructor(private readonly maxBytes: number = MAX_LINE_BYTES) {}

  push(chunk: Buffer | string): string[] {
    this.buf += typeof chunk === 'string' ? chunk : this.utf8.write(chunk);
    const parts = this.buf.split('\n');
    this.buf = parts.pop() ?? '';
    const tooLong = (p: string) => Buffer.byteLength(p, 'utf8') > this.maxBytes;
    if (tooLong(this.buf) || parts.some(tooLong)) {
      this.buf = '';
      throw new LineTooLongError(this.maxBytes);
    }
    return parts.map((p) => p.replace(/\r$/, '')).filter((p) => p.length > 0);
  }
}
