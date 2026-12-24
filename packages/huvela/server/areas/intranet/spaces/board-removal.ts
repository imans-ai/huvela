import { and, desc, eq, gt, isNotNull, isNull, lte, or } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType, emit } from '../../../kernel/notifications';
import { Duration } from '../../../kernel/quantities';
import { Instant } from '../../../kernel/time';
import { findPublicationRow } from '../interactions/targets';
import { noPermission, notFound, refuse } from '../publications/errors';
import { publicationKind, publicationPage } from '../publications/kinds';
import { intranetPublication } from '../publications/schema';
import { BOARDS_MANAGE, activeRepresentatives, boardRules } from './boards';
import { intranetBoardRemoval as removals } from './schema';
import { findSpace } from './spaces';

const key = (ctx: OperationContext, publicationId: Id, revisionId: Id) => and(
  eq(removals.organizationId, ctx.organization.id), eq(removals.publicationId, publicationId), eq(removals.revisionId, revisionId),
);

/** A separate read path, used before text, snippets and attachments leave the area. */
export async function boardRestriction(ctx: OperationContext, publicationId: Id, revisionId: Id | null) {
  if (!revisionId) return null;
  const [row] = await ctx.tx.select().from(removals).where(and(key(ctx, publicationId, revisionId), eq(removals.restored, false), or(
    isNotNull(removals.approvedBy), gt(removals.concealedUntil, ctx.clock.now()),
  )));
  return row ?? null;
}

export function boardRestrictionQuery(ctx: OperationContext) {
  return ctx.tx.select({ id: removals.id }).from(removals).where(and(
    eq(removals.organizationId, ctx.organization.id), eq(removals.publicationId, intranetPublication.id), eq(removals.revisionId, intranetPublication.publishedVersionId),
    eq(removals.restored, false), or(isNotNull(removals.approvedBy), gt(removals.concealedUntil, ctx.clock.now())),
  ));
}

export const boardRemoved = defineNotificationType({
  key: 'intranet.board_post_removed', labelKey: 'huvela.intranet.boards.title', titleKey: 'huvela.intranet.board_removal.removed',
  bodyKey: 'huvela.intranet.board_removal.removed', channels: ['in_app'], mandatory: true, sensitivity: 'normal', params: {},
  link: ({ subject }) => publicationPage(subject.id),
});

/** Called after the feed has admitted the Board constituency. Never returns withheld content. */
export async function boardRemovalNotices(ctx: OperationContext, spaceId: Id) {
  const now = ctx.clock.now();
  return ctx.tx.select({ id: intranetPublication.id, reason: removals.reason, version: removals.version })
    .from(intranetPublication).innerJoin(removals, and(
      eq(removals.organizationId, intranetPublication.organizationId), eq(removals.publicationId, intranetPublication.id),
      eq(removals.revisionId, intranetPublication.publishedVersionId),
    )).where(and(
      eq(intranetPublication.organizationId, ctx.organization.id), eq(intranetPublication.spaceId, spaceId),
      eq(intranetPublication.lifecycle, 'published'), lte(intranetPublication.publishedAt, now),
      or(isNull(intranetPublication.expiresAt), gt(intranetPublication.expiresAt, now)),
      isNotNull(removals.approvedBy), eq(removals.restored, false),
    )).orderBy(desc(intranetPublication.publishedAt)).limit(20);
}

type Decision
  = | { action: 'propose'; reason: string; conceal?: boolean }
    | { action: 'approve' | 'appeal' | 'restore' | 'uphold' };

/** A decision is bound to one published revision. The general moderation queue cannot remove Board content. */
export const decideBoardRemoval = defineCommand('intranet.decideBoardRemoval', async (ctx, input: { publicationId: Id } & Decision) => {
  const actor = ctx.actor;
  if (actor.kind !== 'user' || (input.action !== 'appeal' && !ctx.can(BOARDS_MANAGE))) throw noPermission(BOARDS_MANAGE);
  const row = await findPublicationRow(ctx, input.publicationId, { lock: true });
  const space = await findSpace(ctx, row.spaceId);
  if (space.kind !== 'representatives_board' || !row.publishedVersionId || row.lifecycle !== 'published') throw notFound('publication');
  const where = key(ctx, row.id, row.publishedVersionId);
  const [before] = await ctx.tx.select().from(removals).where(where).for('update');
  ctx.expectVersion(before?.version ?? 0);
  const { removalReasons } = await boardRules(ctx, space.id);
  let saved: typeof removals.$inferSelect | undefined;
  if (input.action === 'propose') {
    if (before) throw refuse('domain_rule_violated', 'board_removal_already_proposed');
    if (!removalReasons.includes(input.reason)) throw refuse('invalid_input', 'board_removal_reason', ['reason']);
    if (input.conceal && input.reason !== 'personal_data') throw refuse('domain_rule_violated', 'board_conceal_not_allowed');
    [saved] = await ctx.tx.insert(removals).values({
      organizationId: ctx.organization.id, publicationId: row.id, revisionId: row.publishedVersionId, reason: input.reason,
      proposedBy: actor.userId, concealedUntil: input.conceal ? Instant.plus(ctx.clock.now(), Duration.hours(72)) : null,
    }).returning();
  }
  else {
    if (!before || before.restored) throw notFound('publication');
    const sameDecider = actor.userId === before.proposedBy || actor.userId === before.approvedBy;
    let patch: Partial<typeof removals.$inferInsert>;
    if (input.action === 'approve' && !before.approvedBy && !sameDecider && removalReasons.includes(before.reason)) patch = { approvedBy: actor.userId };
    else if (input.action === 'appeal' && before.approvedBy && !before.appealed && before.version === 2 && row.authorPersonId !== null && row.authorPersonId === await linkedPersonOf(ctx)) patch = { appealed: true };
    else if ((input.action === 'restore' || input.action === 'uphold') && before.appealed && !sameDecider) patch = { appealed: false, restored: input.action === 'restore' };
    else throw refuse('domain_rule_violated', 'board_removal_decision_refused');
    [saved] = await ctx.tx.update(removals).set({ ...patch, version: before.version + 1 }).where(where).returning();
  }
  const subject = { kind: publicationKind, id: row.id };
  await recordAuditEvent(ctx, { action: `intranet.board_removal.${input.action}`, subject, reason: saved!.reason, changes: [
    { table: removals, id: saved!.id, fields: [removals.revisionId, removals.reason, removals.concealedUntil, removals.approvedBy, removals.appealed, removals.restored] },
  ] });
  if (input.action === 'approve') {
    await emit(ctx, { type: boardRemoved, recipients: (await activeRepresentatives(ctx, space)).map(personId => ({ personId })), subject, params: {}, key: saved!.id });
  }
  return { id: saved!.id, version: saved!.version };
});
