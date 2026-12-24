import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import { getUnit } from '../../org';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type Instant, LocalDate } from '../../../kernel/time';
import { type CycleRow, cycleToday } from '../cycles/cycles';
import { baselineOf, definitions, revisionsOf, snapshotOf } from '../plans/definitions';
import type { Definition } from '../plans/domain/definition';
import type { GoalProgress, LineProgress } from '../plans/domain/progress';
import { evaluateGoal, measurementLines } from '../plans/measurement';
import type { GoalRow } from '../plans/goals';
import { goalsKeyResult } from '../plans/schema';
import { goalMeasures } from '../updates/measures';
import { goalsResult } from './schema';

export const outcomes = ['achieved', 'partially_achieved', 'missed'] as const;
export type Outcome = (typeof outcomes)[number];
export type Closure = 'assessed' | 'self_only' | 'administrative';
export const factorKinds = ['within_control', 'external', 'mixed'] as const;

export interface SelfAssessment {
  readonly proposedOutcome: Outcome;
  readonly note: { readonly worked: string; readonly didNotWork: string; readonly learned: string };
  readonly factors: readonly { readonly kind: (typeof factorKinds)[number]; readonly text: string }[];
}

export interface Review {
  readonly outcome: Outcome;
  readonly comment: string;
}

type Authored<T> = T & { readonly personId: Id | null; readonly relationshipId: Id; readonly at: Instant };

export interface Assessment {
  readonly self: Authored<SelfAssessment> | null;
  readonly review: Authored<Review> | null;
  readonly response: Authored<{ readonly text: string }> | null;
}

export const noAssessment: Assessment = { self: null, review: null, response: null };

export interface ResultEvidence {
  readonly measuredAt: LocalDate;
  readonly definitionId: Id | null;
  readonly baseline: Awaited<ReturnType<typeof baselineOf>>;
  readonly definition: Definition;
  readonly revisions: Awaited<ReturnType<typeof revisionsOf>>;
  readonly droppedLines: readonly { readonly id: Id; readonly title: string }[];
  readonly readingIds: readonly Id[];
  readonly indicatorIds?: readonly Id[];
  readonly keyResults: readonly LineProgress[];
  readonly progress: Pick<GoalProgress, 'value' | 'coverage'>;
  readonly rawAttainment: number | null;
  readonly addedAfterLock: boolean;
  readonly managerAtActivation: Id | null;
  readonly managerAtClose: Id | null;
  readonly outcome: Outcome | null;
  readonly closure: Closure | null;
  readonly assessment: Assessment;
  readonly reopenedReason: string | null;
}

export type ResultRow = typeof goalsResult.$inferSelect;

export async function latestResults(ctx: OperationContext, goalIds: readonly Id[]): Promise<Map<Id, ResultRow>> {
  if (goalIds.length === 0) return new Map();
  const rows = await ctx.tx.selectDistinctOn([goalsResult.goalId]).from(goalsResult)
    .where(and(eq(goalsResult.organizationId, ctx.organization.id), inArray(goalsResult.goalId, goalIds)))
    .orderBy(asc(goalsResult.goalId), desc(goalsResult.number));
  return new Map(rows.map(row => [row.goalId, row]));
}

/** Current assessor; the manager facts in a Result are evidence, never authority. */
export async function reviewerOf(ctx: OperationContext, goal: GoalRow, cycle: CycleRow, on: LocalDate): Promise<Id | null> {
  if (goal.ownerRelationshipId) return (await people(ctx).managerOf(ctx, { relationshipId: goal.ownerRelationshipId, on })).relationshipId;
  if (goal.ownerUnitId) {
    const unit = await getUnit(ctx, { id: goal.ownerUnitId, on });
    const parentId = unit.node?.parentId;
    return parentId ? people(ctx).unitHead(ctx, { unitId: parentId, on }) : null;
  }
  const reviewer = cycle.settings.organizationReviewerRelationshipId;
  if (!reviewer) return null;
  const [active] = await people(ctx).relationshipFacts(ctx, { on, relationshipIds: [reviewer as Id] });
  return active ? reviewer as Id : null;
}

export async function captureEvidence(ctx: OperationContext, goal: GoalRow, cycle: CycleRow, input: {
  assessment?: Assessment;
  closure?: Closure | null;
  reopenedReason?: string | null;
} = {}): Promise<ResultEvidence> {
  const today = cycleToday(ctx, cycle);
  const measuredAt = LocalDate.min(today, cycle.endsOn);
  const current = await definitions.at(ctx, { subjectId: goal.id, date: today });
  const definition = current.state === 'known' ? current.value.definition : await snapshotOf(ctx, goal);
  const [measures, droppedLines, baseline, revisions] = await Promise.all([
    goalMeasures(ctx, [goal], new Map([[cycle.id, cycle]]), measuredAt),
    ctx.tx.select({ id: goalsKeyResult.id, title: goalsKeyResult.title }).from(goalsKeyResult)
      .where(and(eq(goalsKeyResult.organizationId, ctx.organization.id), eq(goalsKeyResult.goalId, goal.id), eq(goalsKeyResult.state, 'dropped')))
      .orderBy(asc(goalsKeyResult.position)),
    baselineOf(ctx, goal, cycle),
    revisionsOf(ctx, goal.id),
  ]);
  const lines = measurementLines(definition);
  const { progress, readingIds, indicatorIds } = await evaluateGoal(ctx, goal, lines, measures.get(goal.id), measuredAt);
  let weighted = 0;
  let weight = 0;
  for (const line of lines) {
    const raw = progress.lines.find(item => item.id === line.id)?.attainment ?? null;
    if (raw === null) continue;
    weighted += raw * Number(line.weight);
    weight += Number(line.weight);
  }
  const manager = async (on: LocalDate) => goal.ownerRelationshipId
    ? (await people(ctx).managerOf(ctx, { relationshipId: goal.ownerRelationshipId, on })).relationshipId
    : null;
  const assessment = input.assessment ?? noAssessment;
  return {
    measuredAt,
    definitionId: current.state === 'known' ? current.id : null,
    baseline,
    definition,
    revisions,
    droppedLines,
    readingIds,
    indicatorIds,
    keyResults: progress.lines,
    progress: { value: progress.value, coverage: progress.coverage },
    rawAttainment: weight === 0 ? null : weighted / weight,
    addedAfterLock: goal.addedAfterLock,
    managerAtActivation: goal.activatedOn ? await manager(goal.activatedOn) : null,
    managerAtClose: input.closure ? await manager(today) : null,
    outcome: input.closure === 'assessed' ? assessment.review?.outcome ?? null : input.closure === 'self_only' ? assessment.self?.proposedOutcome ?? null : null,
    closure: input.closure ?? null,
    assessment,
    reopenedReason: input.reopenedReason ?? null,
  };
}
