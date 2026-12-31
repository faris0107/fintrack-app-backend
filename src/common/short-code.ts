import { createHash, randomInt } from 'crypto';

// No 0/O, 1/I/L or U, which are easy to misread
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** Random code that is easy to read out and type. Only store its hash. */
export function newShortCode(length: number): string {
  return Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
}

/** Ignores case, spaces and dashes, so a retyped code still matches. */
export function hashShortCode(code: string): string {
  return createHash('sha256').update(code.toUpperCase().replace(/[^0-9A-Z]/g, '')).digest('hex');
}
