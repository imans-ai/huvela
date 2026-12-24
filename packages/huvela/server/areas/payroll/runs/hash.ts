/**
 * The content hash of the area's records (an Input Set, a Hand-off Package): SHA-256 of the
 * canonical JSON of a value (`domain/lifecycle.ts`), so the same content always has the same hash.
 */
import { createHash } from 'node:crypto';
import { canonicalJson } from './domain/lifecycle';

export const contentHash = (value: unknown): string => createHash('sha256').update(canonicalJson(value)).digest('hex');
