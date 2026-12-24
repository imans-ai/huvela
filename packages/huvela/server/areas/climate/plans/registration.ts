import { and, desc, eq, lt } from 'drizzle-orm';
import { z } from 'zod';
import type { planChanged } from '../../../kernel/action-plans';
import { PLAN_STATES, SCOPE_KINDS, actionPlanKind } from '../../../kernel/action-plans';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { defineHomeCard } from '../../../kernel/nav';
import { type OutboxEvent, defineEventType, publish } from '../../../kernel/outbox';
import { Duration } from '../../../kernel/quantities';
import { Instant, LocalDate } from '../../../kernel/time';
import { climateRound } from '../rounds/schema';
import { PLAN_ORIGIN, myPlans, readPublicationFacts } from './plans';
import { climatePlanFinding as finding } from './schema';

/** Event types spell the entity `actionPlan`, not `action_plan`. */
export const climatePlanChanged = defineEventType('climate.actionPlan.changed.v1', z.object({
  planId: Id.schema, roundId: Id.schema, state: z.enum(PLAN_STATES), scope: z.enum(SCOPE_KINDS),
  unitId: Id.schema.nullable(), ownerPersonId: Id.schema, dueOn: LocalDate.schema.nullable(),
}));

export async function onPlanChanged(ctx: CommandContext, event: OutboxEvent<z.infer<typeof planChanged.data>>): Promise<void> {
  if (event.data.originKind !== PLAN_ORIGIN) return;
  const where = and(eq(finding.organizationId, ctx.organization.id), eq(finding.planId, event.data.planId));
  const [row] = await ctx.tx.select().from(finding).where(where).for('update');
  if (!row) return;
  const { state, planId } = event.data;
  const publishedAt = row.publishedAt ?? (state === 'active' ? event.occurredAt : null);
  const closedAt = row.closedAt ?? (state === 'completed' || state === 'not_pursued' || state === 'cancelled' ? event.occurredAt : null);
  if (publishedAt !== row.publishedAt || closedAt !== row.closedAt) {
    await ctx.tx.update(finding).set({ publishedAt, closedAt }).where(where);
    await recordAuditEvent(ctx, { action: 'climate.plan.publication_changed', subject: { kind: actionPlanKind, id: planId },
      changes: [{ table: finding, id: row.id, fields: [finding.publishedAt, finding.closedAt] }],
    });
  }
  const view = await readPublicationFacts(ctx, planId);
  await publish(ctx, climatePlanChanged, {
    subject: { kind: actionPlanKind, id: planId }, occurredAt: event.occurredAt,
    data: { planId, roundId: row.roundId, state, scope: view.scope.kind, unitId: view.scope.kind === 'unit' ? view.scope.unitId : null,
      ownerPersonId: view.owner.personId, dueOn: view.dueOn },
  });
}

async function recentTitles(ctx: Parameters<typeof myPlans>[0]) {
  const since = Instant.plus(ctx.clock.now(), Duration.hours(-30 * 24));
  return (await myPlans(ctx, {})).filter(row => (row.closedAt ?? row.publishedAt ?? '') >= since).map(row => row.title).slice(0, 3);
}

export const climatePlanHome = defineHomeCard({
  id: 'climate.action-plans', permission: 'huvela.self.use',
  visible: async ctx => (await recentTitles(ctx)).length > 0,
  data: recentTitles,
});

export async function invitationPlanLine(ctx: OperationContext, round: Pick<typeof climateRound.$inferSelect, 'seriesId' | 'opensAt'>) {
  if (!round.seriesId || !ctx.can('huvela.self.use')) return null;
  const [previous] = await ctx.tx.select({ id: climateRound.id }).from(climateRound).where(and(
    eq(climateRound.organizationId, ctx.organization.id), eq(climateRound.seriesId, round.seriesId),
    eq(climateRound.state, 'released'), lt(climateRound.closedAt, round.opensAt),
  )).orderBy(desc(climateRound.closedAt), desc(climateRound.id)).limit(1);
  if (!previous) return null;
  const rows = (await myPlans(ctx, {})).filter(row => row.sourceRoundId === previous.id);
  const completed = rows.reduce((count, row) => count + row.actionsDone, 0);
  const notPursued = rows.filter(row => row.state === 'not_pursued').length;
  return completed || notPursued ? { completed, notPursued } : null;
}
