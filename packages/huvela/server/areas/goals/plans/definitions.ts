import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { type DueWork, defineWorkKind, schedule } from '../../../kernel/scheduler';
import { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { type CycleRow, cycleToday, requireCycle } from '../cycles/cycles';
import { goalKind } from '../cycles/kinds';
import type { Definition } from './domain/definition';
import { type GoalRow, findGoal, subjectOf } from './goals';
import { goalsGoal, goalsGoalDefinition, goalsKeyResult } from './schema';

export const planLockWork = defineWorkKind('goals.captureBaseline', z.object({ goalId: Id.schema }));

export async function scheduleBaseline(ctx: CommandContext, row: GoalRow, cycle: CycleRow) {
  await schedule(ctx, planLockWork, {
    subject: { kind: goalKind, id: row.id },
    key: row.id,
    due: { date: cycle.planLockOn, timeZone: cycle.timeZone },
    payload: { goalId: row.id },
  });
}

export async function captureBaseline(ctx: CommandContext, work: DueWork<{ goalId: Id }>) {
  const row = await findGoal(ctx, work.payload.goalId, { lock: true });
  if (!row || row.state !== 'active' || row.baselineDefinitionId) return;
  const cycle = await requireCycle(ctx, row.cycleId);
  if (LocalDate.isBefore(cycleToday(ctx, cycle), cycle.planLockOn)) {
    await scheduleBaseline(ctx, row, cycle);
    return;
  }
  const baseline = await baselineOf(ctx, row, cycle);
  if (!baseline) return;
  await ctx.tx.update(goalsGoal).set({ baselineDefinitionId: baseline.id, baselineCapturedOn: baseline.capturedOn }).where(eq(goalsGoal.id, row.id));
  await recordAuditEvent(ctx, {
    action: 'goals.goal.baseline_captured',
    subject: subjectOf(row),
    changes: [{ table: goalsGoal, id: row.id, fields: [goalsGoal.baselineDefinitionId, goalsGoal.baselineCapturedOn] }],
  });
}

export const definitions = defineTimeline({
  name: 'goals.definition',
  table: goalsGoalDefinition,
  subject: goalKind,
  anchors: async (ctx, id) => {
    const row = await findGoal(ctx, id);
    return row ? subjectOf(row) : {};
  },
});

export async function snapshotOf(ctx: OperationContext, row: GoalRow): Promise<Definition> {
  const lines = await ctx.tx.select().from(goalsKeyResult).where(and(
    eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, row.id), eq(goalsKeyResult.state, 'active'),
  )).orderBy(asc(goalsKeyResult.position));
  return {
    title: row.title,
    description: row.description,
    ambition: row.ambition,
    startsOn: row.startsOn,
    dueOn: row.dueOn,
    weight: row.weight,
    keyResults: lines.map(line => ({
      id: line.id,
      title: line.title,
      kind: line.kind,
      direction: line.direction,
      unitLabel: line.unitLabel,
      currency: line.currency,
      startValue: line.startValue,
      targetValue: line.targetValue,
      bound: line.bound,
      lowerValue: line.lowerValue,
      upperValue: line.upperValue,
      observationCadence: line.observationCadence,
      milestones: line.milestones,
      weight: line.weight,
      pace: line.pace,
      ...(line.source === 'update' ? {} : { source: line.source, indicatorId: line.indicatorId, bindingMode: line.bindingMode, sourceGoalId: line.sourceGoalId }),
    })),
  };
}

/** An active goal without a definition row enters the Timeline on first write. */
export async function ensureDefinition(ctx: CommandContext, row: GoalRow, date: LocalDate) {
  const current = await definitions.at(ctx, { subjectId: row.id, date });
  if (current.state === 'known') return current;
  await definitions.change(ctx, { subjectId: row.id, from: row.activatedOn ?? date, value: { definition: await snapshotOf(ctx, row) } });
  const written = await definitions.at(ctx, { subjectId: row.id, date });
  if (written.state !== 'known') throw new Error('goals: the written definition was not found');
  return written;
}

export async function baselineOf(ctx: OperationContext, row: GoalRow, cycle: CycleRow) {
  if (!row.activatedOn) return null;
  const capturedOn = row.baselineCapturedOn ?? LocalDate.max(row.activatedOn, cycle.planLockOn);
  if (row.baselineDefinitionId) {
    const [pinned] = await ctx.tx.select({ definition: goalsGoalDefinition.definition }).from(goalsGoalDefinition).where(and(
      eq(goalsGoalDefinition.organizationId, ctx.organization.id), eq(goalsGoalDefinition.subjectId, row.id), eq(goalsGoalDefinition.id, row.baselineDefinitionId),
    ));
    if (pinned) return { id: row.baselineDefinitionId, capturedOn, definition: pinned.definition };
  }
  if (LocalDate.isBefore(cycleToday(ctx, cycle), capturedOn)) return null;
  const current = await definitions.at(ctx, { subjectId: row.id, date: capturedOn });
  return current.state === 'known' ? { id: current.id, capturedOn, definition: current.value.definition } : null;
}

export async function revisionsOf(ctx: OperationContext, goalId: Id) {
  const history = await definitions.history(ctx, { subjectId: goalId, includeSuperseded: true });
  return [...history.rows, ...history.superseded]
    .filter(entry => entry.reason !== null)
    .map(entry => ({ id: entry.id, kind: entry.kind, effectiveOn: entry.from, reason: entry.reason }));
}
