import { alias } from 'drizzle-orm/pg-core';
import { and, between, eq, gte, inArray, isNull, lt } from 'drizzle-orm';
import type { FactRow, Period } from '../../kernel/analytics';
import { HuvelaError } from '../../kernel/errors';
import type { OperationContext } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { relationshipFacts } from '../../kernel/people-port';
import { activeOnly } from '../../kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../kernel/time';
import { learningCompliance } from './certifications/policies';
import { evidenceInOrder, evaluateCompliance } from './compliance/reads';
import { deliveryActivity } from './delivery/privacy';
import { learningRequest } from './delivery/schema';
import { learningTrainingRecord } from './records/schema';

interface PopulationWindow {
  readonly relationshipIds: readonly Id[];
  readonly period: Period;
}

function requirePermission(ctx: OperationContext, permission: Parameters<OperationContext['can']>[0]): void {
  if (!ctx.can(permission)) throw new HuvelaError('no_permission', { params: { permission } });
}

/** The evaluator supplies the granted spine population. Read only coded quantities and dates. */
export async function trainingRecordFacts(ctx: OperationContext, { period, relationshipIds }: PopulationWindow): Promise<readonly FactRow[]> {
  requirePermission(ctx, 'huvela.learning.view');
  if (relationshipIds.length === 0) return [];
  const r = learningTrainingRecord;
  const next = alias(r, 'learning_analytics_training_supersession');
  const rows = await ctx.tx.select({ relationship: r.relationshipId, date: r.completedOn, snapshot: r.snapshot })
    .from(r).leftJoin(next, and(eq(next.organizationId, r.organizationId), eq(next.supersedesId, r.id)))
    .where(and(eq(r.organizationId, ctx.organization.id), inArray(r.relationshipId, relationshipIds), between(r.completedOn, period.from, period.to), isNull(next.id),
      activeOnly(ctx, { activity: 'learning.training_records', person: r.personId, legalEntity: r.legalEntityId })));
  return rows.filter(({ snapshot }) => !snapshot.discreet).map(({ relationship, date, snapshot }) => ({
    relationship, date, hours: (snapshot.inPersonMinutes + snapshot.distanceMinutes) / 60,
    completed: snapshot.outcome === 'completed' || snapshot.outcome === 'passed',
  }));
}

/** The owner evaluates requirements at each reference date; analytics only sums their components. */
export async function mandatoryTrainingFacts(ctx: OperationContext, { period, relationshipIds }: PopulationWindow): Promise<readonly FactRow[]> {
  requirePermission(ctx, learningCompliance);
  if (relationshipIds.length === 0) return [];
  const through = LocalDate.min(period.to, Instant.inZone(ctx.clock.now(), TimeZone.utc).date);
  const dates = new Set<LocalDate>();
  for (let month = LocalDate.startOfMonth(period.from); month <= through; month = LocalDate.addMonths(month, 1)) {
    const end = LocalDate.endOfMonth(month);
    if (end <= through) dates.add(end);
  }
  if (period.to <= through) dates.add(period.to);
  const result: FactRow[] = [];
  for (const date of dates) {
    const rows = await evaluateCompliance(ctx, await relationshipFacts(ctx, { on: date, relationshipIds }), date, [], { excludeRestricted: true });
    const totals = new Map<Id, { required: number; compliant: number }>();
    for (const row of rows) {
      if (row.due > date || ['exempt', 'unknown', 'needs_review'].includes(row.status)) continue;
      const total = totals.get(row.relationshipId) ?? { required: 0, compliant: 0 };
      total.required += 1;
      if (evidenceInOrder(row.status)) total.compliant += 1;
      totals.set(row.relationshipId, total);
    }
    for (const [relationship, total] of totals) result.push({ relationship, from: date, to: date, ...total });
  }
  return result;
}

/** Amounts currently approved, grouped by the request's submission date (UTC), not actual spend. */
export async function approvedTrainingRequestCosts(ctx: OperationContext, { period, relationshipIds }: PopulationWindow): Promise<readonly FactRow[]> {
  requirePermission(ctx, 'huvela.learning.manage');
  if (relationshipIds.length === 0) return [];
  const r = learningRequest;
  const rows = await ctx.tx.select({ relationship: r.relationshipId, submittedAt: r.createdAt, details: r.details }).from(r)
    .where(and(eq(r.organizationId, ctx.organization.id), eq(r.state, 'approved'), inArray(r.relationshipId, relationshipIds),
      gte(r.createdAt, Instant.startOfDay(period.from, TimeZone.utc)), lt(r.createdAt, Instant.startOfDay(LocalDate.addDays(period.to, 1), TimeZone.utc)),
      activeOnly(ctx, { activity: deliveryActivity, person: r.personId, legalEntity: r.legalEntityId })));
  return rows.map(({ relationship, submittedAt, details }) => ({
    relationship, date: Instant.inZone(submittedAt, TimeZone.utc).date, amount: details.amount, currency: details.currency,
  }));
}
