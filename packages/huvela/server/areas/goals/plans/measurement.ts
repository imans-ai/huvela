import { and, eq } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { latestResults } from '../closing/evidence';
import { requireCycle } from '../cycles/cycles';
import { readingHistory, standingReadings } from '../indicators/indicators';
import { type GoalMeasures, goalMeasures } from '../updates/measures';
import { definitions, snapshotOf } from './definitions';
import type { Definition, KeyResultLine } from './domain/definition';
import { indicatorProgress } from './domain/indicator-progress';
import type { KeyResultState } from './domain/model';
import { type LineProgress, type ProgressLine, goalProgress } from './domain/progress';
import { goalsGoal } from './schema';
import { contained } from './sources';

type Goal = Omit<typeof goalsGoal.$inferSelect, 'cancelReason' | 'disagreementNote'>;
type Line = KeyResultLine & ProgressLine;

export function measurementLines(definition: Definition): Line[] {
  return definition.keyResults.flatMap(line => line.id === null ? [] : [{ ...line, id: line.id, state: 'active' as const, startsOn: definition.startsOn, dueOn: definition.dueOn }]);
}

/** Resolve numeric dependencies without exposing the source goal or losing the Reading evidence. */
export async function evaluateGoal(ctx: OperationContext, goal: Goal, lines: readonly (Line & { state: KeyResultState })[], measured: GoalMeasures | undefined, on: LocalDate, visiting = new Set<Id>()): Promise<{ progress: ReturnType<typeof goalProgress>; readingIds: Id[]; indicatorIds: Id[] }> {
  const derived = new Map<string, LineProgress>();
  const ids = new Set<Id>();
  const indicators = new Set<Id>();
  const readings = (id: string) => measured?.readingsOf(id as Id) ?? [];
  visiting.add(goal.id);
  for (const line of lines) {
    if (line.state !== 'active') continue;
    if (line.indicatorId && line.bindingMode) {
      const indicatorId = line.indicatorId as Id;
      indicators.add(indicatorId);
      const last = LocalDate.min(line.dueOn, on);
      const rows = LocalDate.isBefore(last, line.startsOn) ? [] : standingReadings(await readingHistory(ctx, indicatorId, line.startsOn, last));
      for (const row of rows) ids.add(row.id);
      derived.set(line.id, indicatorProgress(line, rows.map(row => ({ asOf: row.observedOn, value: row.value })), line.bindingMode, on));
    }
    else if (line.sourceGoalId) {
      let progress: number | null = null;
      let coverage = 0;
      const id = line.sourceGoalId as Id;
      if (!visiting.has(id)) {
        const [source] = await ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, ctx.organization.id), eq(goalsGoal.id, id)));
        const asOf = LocalDate.min(on, line.dueOn);
        if (source && (source.state === 'active' || source.state === 'closed') && !LocalDate.isBefore(asOf, line.startsOn) && !await contained(ctx, source, goal, (await accessContext(ctx)).today)) {
          const cycle = await requireCycle(ctx, source.cycleId);
          const through = LocalDate.min(asOf, cycle.endsOn);
          const stored = source.state === 'closed' ? (await latestResults(ctx, [id])).get(id) : undefined;
          if (stored && !LocalDate.isAfter(stored.evidence.measuredAt, asOf)) {
            ({ value: progress, coverage } = stored.evidence.progress);
            for (const rid of stored.evidence.readingIds) ids.add(rid);
            if (!stored.sealed) for (const iid of stored.evidence.indicatorIds ?? []) indicators.add(iid);
          }
          else {
            const current = await definitions.at(ctx, { subjectId: id, date: through });
            const definition = current.state === 'known' ? current.value.definition : await snapshotOf(ctx, source);
            const measures = await goalMeasures(ctx, [source], new Map([[cycle.id, cycle]]), through);
            const child = await evaluateGoal(ctx, source, measurementLines(definition), measures.get(id), through, visiting);
            ({ value: progress, coverage } = child.progress);
            for (const rid of child.readingIds) ids.add(rid);
            for (const iid of child.indicatorIds) indicators.add(iid);
          }
        }
      }
      derived.set(line.id, { id: line.id, progress, attainment: progress, coverage, current: progress === null ? null : String(progress * 100), pace: null });
    }
    else {
      for (const row of readings(line.id)) ids.add(row.id);
    }
  }
  visiting.delete(goal.id);
  return { progress: goalProgress(lines, readings, on, derived), readingIds: [...ids], indicatorIds: [...indicators] };
}
