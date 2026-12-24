import { and, eq } from 'drizzle-orm';
import { recordAuditEvent } from '../../kernel/audit';
import type { CommandContext, OperationContext } from '../../kernel/http';
import { type Id, defineSubjectKind } from '../../kernel/ids';
import { type ItemClock, clockedItemOf, defineItemClock, trackItem } from '../../kernel/privacy';
import { LocalDate } from '../../kernel/time';
import { scope } from './access';
import { successionExitRisk as risk } from './judgements/schema';
import { successionNomination as nomination } from './nominations/schema';
import { successionPlan as plan } from './plans/schema';
import { successionPoolMembership as member } from './pools/schema';
import { successionReview as review } from './reviews/schema';

export const nominationKind = defineSubjectKind('succession_nomination');
export const membershipKind = defineSubjectKind('succession_pool_membership');
export const reviewKind = defineSubjectKind('succession_review');
export const planKind = defineSubjectKind('succession_plan');
export const riskKind = defineSubjectKind('succession_exit_risk');

// LGPD balancing and periods need specialist validation before release (LGPD guide).
const lifecycle = [{ field: 'closedDue', afterDays: 0 }] as const;
const individual = [...lifecycle, { field: 'employmentDue', afterDays: 0 }] as const;

export const nominationClock = defineItemClock({ key: 'succession.nomination_retention', activity: 'succession.nominations', itemKind: nominationKind,
  triggers: individual, async dispose(ctx, { item }) {
    const rows = await ctx.tx.delete(nomination).where(and(scope(ctx, nomination), eq(nomination.id, item.id))).returning({ id: nomination.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'succession.nomination.disposed', subject: item, changes: [{ table: nomination, id: item.id, fields: [nomination.id] }] });
  },
});

export const membershipClock = defineItemClock({ key: 'succession.membership_retention', activity: 'succession.pools', itemKind: membershipKind,
  triggers: individual, async dispose(ctx, { item }) {
    const rows = await ctx.tx.delete(member).where(and(scope(ctx, member), eq(member.id, item.id))).returning({ id: member.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'succession.membership.disposed', subject: item, changes: [{ table: member, id: item.id, fields: [member.id] }] });
  },
});

export const planClock = defineItemClock({ key: 'succession.plan_retention', activity: 'succession.planning', itemKind: planKind,
  triggers: lifecycle, async dispose(ctx, ref) {
    const [child] = await ctx.tx.select({ id: nomination.id }).from(nomination)
      .where(and(scope(ctx, nomination), eq(nomination.planId, ref.item.id))).limit(1);
    // A nomination can be on its own Legal Hold. Never delete it through its parent.
    if (child) return 'deferred';
    const rows = await ctx.tx.delete(plan).where(and(scope(ctx, plan), eq(plan.id, ref.item.id))).returning({ id: plan.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'succession.plan.disposed', subject: ref.item, changes: [{ table: plan, id: ref.item.id, fields: [plan.id] }] });
  },
});

export const reviewClock = defineItemClock({ key: 'succession.review_retention', activity: 'succession.reviews', itemKind: reviewKind,
  triggers: lifecycle, async dispose(ctx, { item }) {
    // Keep outcomes on their own clocks; only remove references to the disposed meeting.
    const nominations = await ctx.tx.update(nomination).set({ reviewId: null }).where(and(scope(ctx, nomination), eq(nomination.reviewId, item.id))).returning({ id: nomination.id });
    const members = await ctx.tx.update(member).set({ reviewId: null }).where(and(scope(ctx, member), eq(member.reviewId, item.id))).returning({ id: member.id });
    const risks = await ctx.tx.update(risk).set({ reviewId: null }).where(and(scope(ctx, risk), eq(risk.reviewId, item.id))).returning({ id: risk.id });
    const rows = await ctx.tx.delete(review).where(and(scope(ctx, review), eq(review.id, item.id))).returning({ id: review.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'succession.review.disposed', subject: item, changes: [
      { table: review, id: item.id, fields: [review.id] },
      ...nominations.map(({ id }) => ({ table: nomination, id, fields: [nomination.reviewId] })),
      ...members.map(({ id }) => ({ table: member, id, fields: [member.reviewId] })),
      ...risks.map(({ id }) => ({ table: risk, id, fields: [risk.reviewId] })),
    ] });
  },
});

export async function retain(ctx: CommandContext, clock: ItemClock, id: Id, personIds: readonly Id[], options: {
  legalEntityId?: Id | null; closedOn?: LocalDate; employmentEndedOn?: LocalDate | null;
} = {}) {
  const item = { kind: clock.itemKind, id };
  const tracked = options.closedOn ? await clockedItemOf(ctx, { clock, item }) : null;
  await trackItem(ctx, { clock, item, legalEntityId: options.legalEntityId, personIds, fields: {
    ...(options.closedOn && !tracked?.dates.closedDue ? { closedDue: LocalDate.addMonths(options.closedOn, 24) } : {}),
    ...(options.employmentEndedOn !== undefined ? { employmentDue: options.employmentEndedOn && LocalDate.addMonths(options.employmentEndedOn, 6) } : {}),
  } });
}

export async function beforeDisposal(ctx: OperationContext, clock: ItemClock, id: Id, on: LocalDate) {
  const item = await clockedItemOf(ctx, { clock, item: { kind: clock.itemKind, id } });
  return item.state !== 'disposed' && (!item.dueOn || item.dueOn > on);
}
