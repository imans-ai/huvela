/**
 * The evidence chain's arithmetic (ADR 0011), pure: what a link is the hash of, and how a run of
 * links is verified. The hash function is passed in, so this file performs no I/O.
 *
 * Each entry links the Organization, its sequence number, what the hash is of (source and id),
 * the content hash and the previous entry's hash. Changing, removing or reordering an entry
 * breaks every later link. Content lives elsewhere and may be deleted at the end of its
 * retention: the chain covers only the content hash, so it stays verifiable.
 */

/** The `previous_hash` of an Organization's first entry. */
export const GENESIS_HASH = '0'.repeat(64);

const HEX_SHA256 = /^[0-9a-f]{64}$/;

export type HashText = (text: string) => string;

export interface ChainLink {
  readonly organizationId: string;
  readonly sequence: number;
  readonly source: string;
  readonly sourceId: string;
  readonly contentHash: string;
  readonly previousHash: string;
}

export interface StoredLink extends ChainLink {
  readonly hash: string;
}

/** Refuses a content hash that is not a lowercase hex SHA-256. */
export function checkContentHash(hash: string): string {
  if (typeof hash !== 'string' || !HEX_SHA256.test(hash)) throw new TypeError('A content hash is a SHA-256 in lowercase hex (64 characters)');
  return hash;
}

/** The text a link's hash is computed from; versioned so the format can change without ambiguity. */
export function linkText(link: ChainLink): string {
  return ['huvela-evidence-chain-v1', link.organizationId, String(link.sequence), link.source, link.sourceId, link.contentHash, link.previousHash].join('\n');
}

export type ChainProblem = 'entry_missing' | 'link_broken' | 'head_mismatch' | 'content_changed';

export type ChainVerdict
  = | { readonly valid: true; readonly checked: number }
    | { readonly valid: false; readonly sequence: number; readonly problem: ChainProblem };

/**
 * Verifies a run of entries in sequence order: consecutive numbers starting at `from`, each
 * entry's `previous_hash` equal to the hash before it (`previousHash`, the genesis hash at 1),
 * and each stored hash equal to the hash of its link. The first fault found is reported.
 */
export function verifyLinks(entries: readonly StoredLink[], options: { from: number; previousHash: string; hashText: HashText }): ChainVerdict {
  let expectedSequence = options.from;
  let previousHash = options.previousHash;
  for (const entry of entries) {
    if (entry.sequence !== expectedSequence) return { valid: false, sequence: expectedSequence, problem: 'entry_missing' };
    if (entry.previousHash !== previousHash || entry.hash !== options.hashText(linkText(entry))) {
      return { valid: false, sequence: entry.sequence, problem: 'link_broken' };
    }
    previousHash = entry.hash;
    expectedSequence += 1;
  }
  return { valid: true, checked: entries.length };
}
