import type { DataType, RegisterRef } from '../controllers.js';

/** How many registers a value of this type takes. */
export const registerWidth = (type: DataType): 1 | 2 => (type === 'int16' || type === 'uint16' ? 1 : 2);

/** The number held in `words`: the registers as read, as many as the type takes. */
export function decodeValue(words: number[], type: DataType, wordOrder: RegisterRef['wordOrder']): number {
  const bytes = Buffer.alloc(2 * words.length);
  (wordOrder === 'low-first' ? [...words].reverse() : words).forEach((word, i) => bytes.writeUInt16BE(word, 2 * i));
  switch (type) {
    case 'int16':
      return bytes.readInt16BE();
    case 'uint16':
      return bytes.readUInt16BE();
    case 'int32':
      return bytes.readInt32BE();
    case 'uint32':
      return bytes.readUInt32BE();
    case 'float32':
      return bytes.readFloatBE();
  }
}
