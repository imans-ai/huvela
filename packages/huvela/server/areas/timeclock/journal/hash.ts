/** SHA-256 in lowercase hex, for the Recorder chain and Capture Evidence commitments. */
import { createHash, randomBytes } from 'node:crypto';

export function sha256Hex(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** A random salt for a commitment, so that a commitment cannot be reversed by guessing coordinates. */
export function randomSalt(): string {
  return randomBytes(16).toString('hex');
}
