/**
 * Reactions: the four fixed in code, one per person per target, on a Publication or a comment the
 * person can see, after confirming the Community Guidelines. Counts are visible to whoever sees the
 * target; nobody's reactions are listed across targets, and nobody is notified.
 *
 * - `setReaction(ctx, { target, code | null })`: sets, changes or (`null`) removes the reader's own.
 * - `reactionSummaries(ctx, personId, refs)`: counts per code and the reader's own, by target id.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { INTRANET_VIEW, publicationKind } from '../publications/kinds';
import { noPermission } from '../publications/errors';
import { readerOf } from '../publications/visibility';
import { REACTIONS, type Reaction, isReaction } from './domain/model';
import { notAllowed, notFound, refuse } from './errors';
import { commentKind } from './kinds';
import { requireParticipation } from './guidelines';
import { intranetReaction } from './schema';
import { type TargetRef, resolveTarget, seesTarget } from './targets';

export interface ReactionSummary {
  /** How many people reacted with each code. */
  readonly counts: Readonly<Record<Reaction, number>>;
  /** The reader's own, if any. */
  readonly mine: Reaction | null;
}

const EMPTY: Readonly<Record<Reaction, number>> = Object.freeze(Object.fromEntries(REACTIONS.map(code => [code, 0])) as Record<Reaction, number>);

export const emptySummary = (): ReactionSummary => ({ counts: EMPTY, mine: null });

/** The counts and the reader's own reaction of some targets, by target id. */
export async function reactionSummaries(ctx: OperationContext, personId: Id | null, refs: readonly TargetRef[]): Promise<Map<Id, ReactionSummary>> {
  const found = new Map<Id, ReactionSummary>();
  if (refs.length === 0) return found;
  const ids = [...new Set(refs.map(ref => ref.id))];
  const counts = await ctx.tx.select({ targetId: intranetReaction.targetId, code: intranetReaction.code, total: sql<number>`count(*)::int` })
    .from(intranetReaction)
    .where(and(eq(intranetReaction.organizationId, ctx.organization.id), inArray(intranetReaction.targetId, ids)))
    .groupBy(intranetReaction.targetId, intranetReaction.code);
  const own = personId
    ? await ctx.tx.select({ targetId: intranetReaction.targetId, code: intranetReaction.code }).from(intranetReaction)
        .where(and(eq(intranetReaction.organizationId, ctx.organization.id), inArray(intranetReaction.targetId, ids), eq(intranetReaction.personId, personId)))
    : [];
  for (const id of ids) {
    const totals = { ...EMPTY };
    for (const row of counts) if (row.targetId === id) totals[row.code] = Number(row.total);
    found.set(id, { counts: totals, mine: own.find(row => row.targetId === id)?.code ?? null });
  }
  return found;
}

export const setReaction = defineCommand('intranet.setReaction', async (ctx, input: { target: TargetRef; code: Reaction | null }): Promise<ReactionSummary> => {
  if (!ctx.can(INTRANET_VIEW)) throw noPermission(INTRANET_VIEW);
  if (input.code !== null && !isReaction(input.code)) throw refuse('invalid_input', 'unknown_reaction', ['code']);
  const personId = await linkedPersonOf(ctx);
  if (personId === null) throw notAllowed('no_person');
  const target = await resolveTarget(ctx, input.target);
  if (target.space.kind === 'welcome' || target.space.kind === 'representatives_board') throw notAllowed('cannot_post_here');
  if (!await seesTarget(ctx, await readerOf(ctx), target)) throw notFound(input.target.kind === 'comment' ? 'comment' : 'publication');
  await requireParticipation(ctx, { personId, spaceId: target.space.id, kind: 'reaction' });
  const [existing] = await ctx.tx.select().from(intranetReaction).where(and(
    eq(intranetReaction.organizationId, ctx.organization.id),
    eq(intranetReaction.targetKind, input.target.kind),
    eq(intranetReaction.targetId, input.target.id),
    eq(intranetReaction.personId, personId),
  ));
  const subject = { kind: input.target.kind === 'comment' ? commentKind : publicationKind, id: input.target.id };
  if (input.code === null && existing) {
    await ctx.tx.delete(intranetReaction).where(eq(intranetReaction.id, existing.id));
    await recordAuditEvent(ctx, { action: 'intranet.reaction.removed', subject, changes: [{ table: intranetReaction, id: existing.id, fields: [{ column: intranetReaction.code, from: existing.code, to: null }] }] });
  }
  else if (input.code !== null && existing && existing.code !== input.code) {
    await ctx.tx.update(intranetReaction).set({ code: input.code }).where(eq(intranetReaction.id, existing.id));
    await recordAuditEvent(ctx, { action: 'intranet.reaction.changed', subject, changes: [{ table: intranetReaction, id: existing.id, fields: [{ column: intranetReaction.code, from: existing.code, to: input.code }] }] });
  }
  else if (input.code !== null && !existing) {
    const [row] = await ctx.tx.insert(intranetReaction).values({
      organizationId: ctx.organization.id,
      targetKind: input.target.kind,
      targetId: input.target.id,
      publicationId: target.publication.id,
      personId,
      code: input.code,
    }).returning({ id: intranetReaction.id });
    await recordAuditEvent(ctx, { action: 'intranet.reaction.set', subject, changes: [{ table: intranetReaction, id: row!.id, fields: [{ column: intranetReaction.code, to: input.code }] }] });
  }
  else {
    // The same reaction again, or removing none: nothing changes.
    await recordAuditEvent(ctx, { action: 'intranet.reaction.unchanged', subject });
  }
  return (await reactionSummaries(ctx, personId, [input.target])).get(input.target.id)!;
});
