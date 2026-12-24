/**
 * The Organization's evidence chain (ADR 0011): appending content hashes and verifying a range.
 *
 * The head row of the Organization is locked while links are added, so links are numbered
 * without gaps and each one hashes the one before it. Audit events are appended by the commit
 * check, just before the command commits, which keeps that lock short; other Evidence is
 * appended when its owner asks.
 */
import { and, asc, between, eq, inArray } from 'drizzle-orm';
import { type CommandContext, type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { type ChainProblem, GENESIS_HASH, checkContentHash, linkText, verifyLinks } from './domain/chain';
import { checkSource } from './domain/records';
import { AUDIT_EVENT_SOURCE, auditEventContentHash } from './content';
import { sha256Hex } from './hash';
import { auditEvent, evidenceChainEntry, evidenceChainHead } from './schema';

export interface ChainItem {
  readonly source: string;
  readonly sourceId: Id;
  readonly contentHash: string;
}

/** Appends `items` to the context's Organization chain in order; returns their sequence numbers. */
export async function appendToChain(ctx: OperationContext, items: readonly ChainItem[]): Promise<number[]> {
  if (items.length === 0) return [];
  const organizationId = ctx.organization.id;
  await ctx.tx.insert(evidenceChainHead)
    .values({ organizationId, lastSequence: 0, lastHash: GENESIS_HASH })
    .onConflictDoNothing({ target: evidenceChainHead.organizationId });
  const [head] = await ctx.tx.select().from(evidenceChainHead)
    .where(eq(evidenceChainHead.organizationId, organizationId))
    .for('update');
  let sequence = head!.lastSequence;
  let previousHash = head!.lastHash;
  const rows = items.map((item) => {
    sequence += 1;
    const link = { organizationId, sequence, source: item.source, sourceId: item.sourceId, contentHash: item.contentHash, previousHash };
    const hash = sha256Hex(linkText(link));
    previousHash = hash;
    return { ...link, hash };
  });
  // Large commands can exceed PostgreSQL's bind-parameter limit in a single insert.
  const batchSize = 1_000;
  for (let start = 0; start < rows.length; start += batchSize) {
    await ctx.tx.insert(evidenceChainEntry).values(rows.slice(start, start + batchSize));
  }
  await ctx.tx.update(evidenceChainHead)
    .set({ lastSequence: sequence, lastHash: previousHash })
    .where(eq(evidenceChainHead.id, head!.id));
  return rows.map(row => row.sequence);
}

export interface EvidenceInput {
  /** What kind of Evidence, `<module>.<thing>` (`documents.version`, `time.punch`). */
  readonly source: string;
  /** The id of the Evidence row in its owner's table. */
  readonly id: Id;
  /** SHA-256 (lowercase hex) of exactly the content that is Evidence. */
  readonly contentHash: string;
}

/**
 * Appends the content hash of a piece of Evidence to the Organization's chain, in the command's
 * transaction. Returns its place in the chain. The Evidence row may later be deleted whole at the
 * end of its retention; the chain stays verifiable because it holds only the hash.
 */
export async function appendEvidence(ctx: CommandContext, evidence: EvidenceInput): Promise<{ sequence: number }> {
  const source = checkSource(evidence.source);
  if (source === AUDIT_EVENT_SOURCE) throw new TypeError('Audit events are appended by the audit module itself');
  const [sequence] = await appendToChain(ctx, [{ source, sourceId: evidence.id, contentHash: checkContentHash(evidence.contentHash) }]);
  return { sequence: sequence! };
}

export interface ChainRange {
  /** First sequence number to verify; default 1. */
  readonly from?: number;
  /** Last sequence number to verify; default the head. */
  readonly to?: number;
}

export type ChainVerification
  = | { readonly valid: true; readonly checked: number; readonly head: { readonly sequence: number; readonly hash: string } }
    | { readonly valid: false; readonly sequence: number; readonly problem: ChainProblem };

const broken = (sequence: number, problem: ChainProblem): ChainVerification => ({ valid: false, sequence, problem });

/**
 * Verifies a range of the Organization's chain: no entry missing, every link intact, the head
 * equal to the last link when the range reaches it, and every audit event still present unchanged.
 * Evidence of other modules is covered by its hash only; its owner compares content with it.
 */
export const verifyEvidenceChain = defineQuery('audit.verifyEvidenceChain', async (ctx, range: ChainRange = {}): Promise<ChainVerification> => {
  const organizationId = ctx.organization.id;
  const [head] = await ctx.tx.select().from(evidenceChainHead).where(eq(evidenceChainHead.organizationId, organizationId));
  if (!head) return { valid: true, checked: 0, head: { sequence: 0, hash: GENESIS_HASH } };
  const from = Math.max(1, Math.trunc(range.from ?? 1));
  const to = Math.min(head.lastSequence, Math.trunc(range.to ?? head.lastSequence));
  if (to < from) return { valid: true, checked: 0, head: { sequence: head.lastSequence, hash: head.lastHash } };

  let previousHash = GENESIS_HASH;
  if (from > 1) {
    const [before] = await ctx.tx.select({ hash: evidenceChainEntry.hash }).from(evidenceChainEntry)
      .where(and(eq(evidenceChainEntry.organizationId, organizationId), eq(evidenceChainEntry.sequence, from - 1)));
    if (!before) return broken(from - 1, 'entry_missing');
    previousHash = before.hash;
  }
  const entries = await ctx.tx.select().from(evidenceChainEntry)
    .where(and(eq(evidenceChainEntry.organizationId, organizationId), between(evidenceChainEntry.sequence, from, to)))
    .orderBy(asc(evidenceChainEntry.sequence));
  const verdict = verifyLinks(entries, { from, previousHash, hashText: sha256Hex });
  if (!verdict.valid) return verdict;
  const last = entries.at(-1);
  if (!last || last.sequence !== to) return broken((last?.sequence ?? from - 1) + 1, 'entry_missing');
  if (to === head.lastSequence && head.lastHash !== last.hash) return broken(head.lastSequence, 'head_mismatch');

  const audited = entries.filter(entry => entry.source === AUDIT_EVENT_SOURCE);
  const byId = new Map<string, typeof auditEvent.$inferSelect>();
  if (audited.length > 0) {
    const events = await ctx.tx.select().from(auditEvent)
      .where(and(eq(auditEvent.organizationId, organizationId), inArray(auditEvent.id, audited.map(entry => entry.sourceId))));
    for (const event of events) byId.set(event.id, event);
  }
  for (const entry of audited) {
    const event = byId.get(entry.sourceId);
    // An audit event disposed of at the end of its retention leaves its hash behind; that is fine.
    if (event && auditEventContentHash(event) !== entry.contentHash) return broken(entry.sequence, 'content_changed');
  }
  return { valid: true, checked: entries.length, head: { sequence: head.lastSequence, hash: head.lastHash } };
});
