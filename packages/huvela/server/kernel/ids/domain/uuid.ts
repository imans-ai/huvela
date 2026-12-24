/**
 * UUID layouts (RFC 9562), hidden behind the `ids` entry point: v7 for ordinary rows
 * (time-ordered), v4 where time must not leak, v5 for deterministic demo ids (ADR 0013).
 * Pure: time and randomness arrive as arguments.
 */
import { sha1 } from './sha1';

/** Fills `count` bytes with cryptographically strong randomness. */
export type RandomBytes = (count: number) => Uint8Array;

const HEX = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, '0'));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export const isUuid = (text: unknown): text is string => typeof text === 'string' && UUID.test(text);

export function formatUuid(bytes: Uint8Array): string {
  const hex = Array.from(bytes.subarray(0, 16), byte => HEX[byte]).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function uuidBytes(uuid: string): Uint8Array {
  if (!isUuid(uuid)) throw new RangeError(`Not a lowercase UUID: ${uuid}`);
  const hex = uuid.replaceAll('-', '');
  return Uint8Array.from({ length: 16 }, (_, index) => Number.parseInt(hex.slice(index * 2, index * 2 + 2), 16));
}

function stamp(bytes: Uint8Array, version: number): Uint8Array {
  bytes[6] = (bytes[6]! & 0x0f) | (version << 4);
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  return bytes;
}

/** A random UUID v4: 122 random bits, nothing about when it was made. */
export function uuidV4(random: RandomBytes): string {
  return formatUuid(stamp(random(16).slice(0, 16), 4));
}

/** A UUID v5: the SHA-1 of a namespace UUID and a name, always the same for the same pair. */
export function uuidV5(namespace: string, name: string): string {
  const nameBytes = new TextEncoder().encode(name);
  const input = new Uint8Array(16 + nameBytes.length);
  input.set(uuidBytes(namespace));
  input.set(nameBytes, 16);
  return formatUuid(stamp(sha1(input).slice(0, 16), 5));
}

const MAX_COUNTER = 0xfff;

/**
 * A UUID v7 generator: 48 bits of Unix milliseconds, then a 12-bit counter, then 62 random bits.
 * Ids from one generator are strictly increasing even within a millisecond or when the clock
 * steps back (RFC 9562 §6.2, method 1): the counter starts at a random value in its lower half
 * each new millisecond and, if it overflows, the generator borrows the next millisecond.
 */
export function uuidV7Generator(random: RandomBytes): (nowMs: number) => string {
  let lastMs = -1;
  let counter = 0;
  return (nowMs) => {
    if (!Number.isSafeInteger(nowMs) || nowMs < 0 || nowMs > 0xffffffffffff) throw new RangeError(`Not a Unix time in milliseconds: ${nowMs}`);
    const bytes = random(16).slice(0, 16);
    if (nowMs > lastMs) {
      lastMs = nowMs;
      counter = ((bytes[6]! << 8) | bytes[7]!) & 0x7ff;
    }
    else if (counter < MAX_COUNTER) {
      counter++;
    }
    else {
      lastMs++;
      counter = ((bytes[6]! << 8) | bytes[7]!) & 0x7ff;
    }
    let ms = lastMs;
    for (let index = 5; index >= 0; index--) {
      bytes[index] = ms % 256;
      ms = Math.floor(ms / 256);
    }
    bytes[6] = 0x70 | (counter >> 8);
    bytes[7] = counter & 0xff;
    bytes[8] = (bytes[8]! & 0x3f) | 0x80;
    return formatUuid(bytes);
  };
}

/** The Unix milliseconds a UUID v7 carries. */
export function uuidV7Time(uuid: string): number {
  return Number.parseInt(uuid.replaceAll('-', '').slice(0, 12), 16);
}

export const uuidVersion = (uuid: string) => Number.parseInt(uuid[14]!, 16);
