/**
 * The secrets of the `devices` kernel module, and how each is kept.
 *
 * - A **device credential** is 32 random bytes, written `alrd_<base64url>`, shown once at enrolment
 *   or rotation. Only its SHA-256 is stored: it has the entropy of a key, so a fast hash is enough,
 *   and the bearer resolver finds a Device from it with one indexed read.
 * - A **Worker PIN** (six digits) and a **one-time code** (eight digits) have little entropy, so
 *   each is kept as scrypt with its own salt (a slow hash implemented in JavaScript, here the
 *   runtime's `node:crypto`, which needs no native module). Stored as `scrypt$<log2
 *   N>$<r>$<p>$<salt>$<hash>`, so the cost can be raised later without a migration. Without a
 *   device credential a PIN opens nothing, and the rate limits bound guessing at a kiosk.
 *
 * None of these values is ever logged, exported or written to an audit event.
 */
import { createHash, randomBytes, randomInt, scrypt, timingSafeEqual } from 'node:crypto';
import { CODE_LENGTH } from './domain/pin';

const CREDENTIAL_PREFIX = 'alrd_';
const CREDENTIAL = /^alrd_[\w-]{43}$/;

/** The cost of a new hash: N = 2^14, r = 8, p = 1 (16 MiB), a key of 32 bytes. */
const COST = { log2N: 14, r: 8, p: 1, keyLength: 32 } as const;

/** A new device credential and what is stored of it. */
export function newCredential(): { credential: string; hash: string; hint: string } {
  const credential = `${CREDENTIAL_PREFIX}${randomBytes(32).toString('base64url')}`;
  return { credential, hash: credentialHash(credential), hint: credential.slice(-4) };
}

/** Whether a presented secret has the shape of a device credential (anything else is not one of ours). */
export function isDeviceCredential(secret: string): boolean {
  return CREDENTIAL.test(secret);
}

/** SHA-256 (hex) of a credential. */
export function credentialHash(credential: string): string {
  return createHash('sha256').update(credential, 'utf8').digest('hex');
}

/** A new one-time code of `CODE_LENGTH` digits, uniformly drawn. */
export function newCode(): string {
  let code = '';
  for (let index = 0; index < CODE_LENGTH; index += 1) code += String(randomInt(10));
  return code;
}

function derive(secret: string, salt: Buffer, cost: { log2N: number; r: number; p: number; keyLength: number }): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(secret, salt, cost.keyLength, { N: 2 ** cost.log2N, r: cost.r, p: cost.p, maxmem: 64 * 1024 * 1024 }, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

/** The slow hash of a PIN or a one-time code, with a new salt. */
export async function slowHash(secret: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(secret, salt, COST);
  return ['scrypt', COST.log2N, COST.r, COST.p, salt.toString('base64url'), key.toString('base64url')].join('$');
}

/** Whether `secret` is the one `stored` was made from. A stored value of another shape never matches. */
export async function slowHashMatches(secret: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, log2N, r, p, salt, hash] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hash, 'base64url');
  const key = await derive(secret, Buffer.from(salt, 'base64url'), { log2N: Number(log2N), r: Number(r), p: Number(p), keyLength: expected.length });
  return key.length === expected.length && timingSafeEqual(key, expected);
}
