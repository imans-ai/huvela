/**
 * The Recorder Journal's chain, pure: the canonical text of a record, hashed with the previous
 * record's hash. Every kind of record (punches and the Recorder's own events) is in one gapless
 * sequence per Recorder, so the canonical text covers the sequence, the kind, the recording instant
 * and every payload field in a fixed order.
 *
 * Capture Evidence is not in the text: only its commitment is (ADR 0045), so the evidence can be
 * disposed of before the punch and the chain still verifies. A tombstone keeps sequence, kind,
 * recording instant and both hashes, which is all a verifier needs once the payload is gone.
 */

/** The `prev_hash` of a Recorder's first record. */
export const JOURNAL_GENESIS = '0'.repeat(64);

/** The format of the canonical text; a new format gets a new tag, never a silent change. */
export const CHAIN_FORMAT = 'huvela-recorder-journal-v1';

/** A payload value as it enters the canonical text. */
export type CanonicalValue = string | number | boolean | null | readonly string[];

export interface CanonicalRecord {
  readonly organizationId: string;
  readonly recorderId: string;
  readonly sequence: number;
  readonly kind: string;
  readonly recordedAt: string;
  /** Every payload field of the kind, by name; absent and `null` are the same. */
  readonly fields: Readonly<Record<string, CanonicalValue | undefined>>;
}

function encode(value: CanonicalValue | undefined): string {
  if (value === undefined || value === null) return 'null';
  if (Array.isArray(value)) return `[${[...value].sort().map(item => JSON.stringify(item)).join(',')}]`;
  return JSON.stringify(value);
}

/**
 * The text a record's hash is computed from: the format tag, the record's identity, its fields
 * sorted by name, and the previous hash last. Pure and stable: the same record always gives the
 * same text.
 */
export function canonicalText(record: CanonicalRecord, previousHash: string): string {
  const fields = Object.keys(record.fields).sort().map(name => `${name}=${encode(record.fields[name])}`);
  return [
    CHAIN_FORMAT,
    record.organizationId,
    record.recorderId,
    String(record.sequence),
    record.kind,
    record.recordedAt,
    ...fields,
    `prev=${previousHash}`,
  ].join('\n');
}

/** A link as stored, for verification. */
export interface StoredLink {
  readonly sequence: number;
  readonly prevHash: string;
  readonly hash: string;
  /** The recomputed hash of the stored payload, or `null` for a tombstone (payload gone). */
  readonly recomputed: string | null;
  readonly unavailableFrom?: number;
}

export type ChainCheck
  = | { readonly valid: true; readonly checked: number; readonly head: { readonly sequence: number; readonly hash: string } | null }
    | { readonly valid: false; readonly sequence: number; readonly problem: 'gap' | 'broken_link' | 'altered' };

/**
 * Verifies a Recorder's links in sequence order, from `firstSequence`: no number missing, each
 * `prev_hash` equal to the previous `hash`, and each payload still giving its hash.
 */
export function verifyLinks(links: readonly StoredLink[], firstSequence = 1, previousHash = JOURNAL_GENESIS): ChainCheck {
  let expected = firstSequence;
  let previous = previousHash;
  for (const link of links) {
    if (link.sequence !== expected && !(link.sequence > expected && link.unavailableFrom === expected && link.recomputed === link.hash)) {
      return { valid: false, sequence: expected, problem: 'gap' };
    }
    if (link.prevHash !== previous) return { valid: false, sequence: link.sequence, problem: 'broken_link' };
    if (link.recomputed !== null && link.recomputed !== link.hash) return { valid: false, sequence: link.sequence, problem: 'altered' };
    previous = link.hash;
    expected = link.sequence + 1;
  }
  const last = links.at(-1);
  return { valid: true, checked: links.length, head: last ? { sequence: last.sequence, hash: last.hash } : null };
}
