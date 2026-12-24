import { and, desc, eq, gt, isNull, lt, lte, or } from 'drizzle-orm';
import { exemptFromAudit, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { refuse } from '../publications/errors';
import { publicationKind } from '../publications/kinds';
import { type Subject, matches } from '../publications/visibility';
import type { FeedEntryKind, FeedEntrySource, FeedHighlight, FeedRendition } from './ports';
import { intranetFeedEntry as table } from './schema';

const kinds = new Map<string, FeedEntryKind>();
const highlights = new Map<string, (ctx: OperationContext) => Promise<readonly FeedHighlight[]>>();

export function registerFeedEntryKind(kind: FeedEntryKind): () => void {
  if (kinds.has(kind.kind)) throw new Error(`Duplicate Feed Entry kind: ${kind.kind}`);
  kinds.set(kind.kind, kind);
  return () => {
    kinds.delete(kind.kind);
  };
}

export function registerFeedHighlights(key: string, read: (ctx: OperationContext) => Promise<readonly FeedHighlight[]>): void {
  highlights.set(key, read);
}

export async function feedHighlights(ctx: OperationContext): Promise<FeedHighlight[]> {
  return (await Promise.all([...highlights.values()].map(read => read(ctx)))).flat();
}

function kindOf(code: string): FeedEntryKind {
  const kind = kinds.get(code);
  if (!kind) throw refuse('invalid_input', 'unknown_feed_kind', ['kind']);
  return kind;
}

async function applyEntry(ctx: CommandContext, input: FeedEntrySource, withdrawnAt: Instant | null) {
  if (!Number.isSafeInteger(input.sourceRevision) || input.sourceRevision < 1 || input.sourceRevision > 2147483647) {
    throw refuse('invalid_input', 'invalid_source_revision', ['sourceRevision']);
  }
  const values = {
    sourceRevision: input.sourceRevision,
    publishedAt: input.publishedAt,
    expiresAt: input.expiresAt ?? null,
    audienceVersionId: input.audienceVersionId ?? null,
    withdrawnAt,
  };
  const [row] = await ctx.tx.insert(table).values({ organizationId: ctx.organization.id, kind: input.kind, reference: input.reference, ...values })
    .onConflictDoUpdate({
      target: [table.organizationId, table.kind, table.reference],
      set: values,
      setWhere: withdrawnAt === null
        ? lt(table.sourceRevision, input.sourceRevision)
        : or(lt(table.sourceRevision, input.sourceRevision), and(eq(table.sourceRevision, input.sourceRevision), isNull(table.withdrawnAt)))!,
    }).returning({ id: table.id });
  await recordAuditEvent(ctx, {
    action: withdrawnAt === null ? 'intranet.feed_entry.recorded' : 'intranet.feed_entry.withdrawn',
    subject: { kind: publicationKind, id: input.reference },
    changes: row ? [{ table, id: row.id, fields: [table.kind, table.sourceRevision, table.withdrawnAt] }] : [],
  });
  return !!row;
}

/** Projection writers are called by trusted composition adapters, never by a UI route. */
export const recordFeedEntry = defineCommand('intranet.recordFeedEntry', async (ctx, input: FeedEntrySource) => {
  kindOf(input.kind);
  return applyEntry(ctx, input, null);
});

export const withdrawFeedEntry = defineCommand('intranet.withdrawFeedEntry', async (ctx, input: FeedEntrySource & { withdrawnAt?: Instant }) => {
  kindOf(input.kind);
  return applyEntry(ctx, input, input.withdrawnAt ?? ctx.clock.now());
});

export const rebuildFeedEntries = defineCommand('intranet.rebuildFeedEntries', async (ctx, input: { kind: string }) => {
  const kind = kindOf(input.kind);
  if (!kind.rebuild) throw refuse('domain_rule_violated', 'feed_rebuild_unsupported');
  let changed = 0;
  for (const item of await kind.rebuild(ctx)) {
    if (await applyEntry(ctx, { ...item, kind: kind.kind }, item.withdrawnAt ?? null)) changed++;
  }
  if (changed === 0) exemptFromAudit(ctx, { reason: 'Feed Entry rebuild did not change any records' });
  return { changed };
});

export interface FeedEntryCard extends FeedRendition {
  readonly kind: string;
  readonly publishedAt: Instant;
}

type Cursor = { id: Id; publishedAt: Instant };

/** Scan in keyset batches, re-checking the owner's visibility before counting an entry. */
export async function projectedEntries(ctx: OperationContext, subject: Subject, after: Cursor | null, limit: number): Promise<FeedEntryCard[]> {
  const items: FeedEntryCard[] = [];
  while (items.length < limit) {
    const rows = await ctx.tx.select().from(table).where(and(
      eq(table.organizationId, ctx.organization.id), isNull(table.withdrawnAt), lte(table.publishedAt, subject.now),
      or(isNull(table.expiresAt), gt(table.expiresAt, subject.now)),
      after ? or(lt(table.publishedAt, after.publishedAt), and(eq(table.publishedAt, after.publishedAt), lt(table.id, after.id))) : undefined,
    )).orderBy(desc(table.publishedAt), desc(table.id)).limit(limit);
    const byKind = new Map<string, Id[]>();
    for (const row of rows) {
      if (row.audienceVersionId && !await matches(ctx, subject, row.audienceVersionId)) continue;
      const refs = byKind.get(row.kind) ?? [];
      refs.push(row.reference);
      byKind.set(row.kind, refs);
    }
    const renditions = new Map<string, Map<Id, FeedRendition>>();
    for (const [code, refs] of byKind) {
      const kind = kinds.get(code);
      if (kind) renditions.set(code, new Map((await kind.render(ctx, refs)).map(item => [item.id, item])));
    }
    for (const row of rows) {
      if (!byKind.get(row.kind)?.includes(row.reference)) continue;
      const card = renditions.get(row.kind)?.get(row.reference);
      if (card) items.push({ title: card.title, summary: card.summary, href: card.href, id: row.id, kind: row.kind, publishedAt: row.publishedAt });
    }
    if (rows.length < limit) break;
    after = rows.at(-1)!;
  }
  return items.slice(0, limit);
}
