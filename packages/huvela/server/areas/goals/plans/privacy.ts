/**
 * Processing Registry declarations of operation group `plans` of the `goals` area. Spread into the
 * area's `privacy.ts`.
 *
 * - `goals.person_goals`: goals owned by an Employment Relationship, their definitions and Key
 *   Results (Data Class `performance`), the plans they sit in, and who contributes to them or
 *   reports for them. Suggested basis: legitimate interest in managing agreed objectives (pending
 *   validation); kept with the personnel record (`labour.records`). The export returns the Person's
 *   goals with their Key Results, and the goals they were Accountable for, Contributor or Reporter
 *   of, by title. No erase handler: a request to erase during employment is an objection decided by
 *   a person.
 *
 * Collective goals are business records with no Data Class; the columns they share with person
 * goals are covered by the same declaration.
 */
import { and, eq, inArray, or } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { goalsBatch, goalsContributor, goalsGoal, goalsGoalDefinition, goalsJourneyAction, goalsKeyResult, goalsNamedViewer, goalsPlan, goalsPlanVersion } from './schema';

/** What the area holds about a Person's own goals and their part in others, for an access request. */
export async function exportPersonGoals(ctx: OperationContext, personId: Id): Promise<unknown> {
  const organizationId = ctx.organization.id;
  const own = await ctx.tx.select().from(goalsGoal).where(and(eq(goalsGoal.organizationId, organizationId), eq(goalsGoal.ownerPersonId, personId)));
  const history = own.length === 0
    ? []
    : await ctx.tx.select({
        goalId: goalsGoalDefinition.subjectId,
        definition: goalsGoalDefinition.definition,
        kind: goalsGoalDefinition.kind,
        reason: goalsGoalDefinition.reason,
        from: goalsGoalDefinition.validFrom,
      }).from(goalsGoalDefinition).where(and(eq(goalsGoalDefinition.organizationId, organizationId), inArray(goalsGoalDefinition.subjectId, own.map(row => row.id))));
  const lines = own.length === 0
    ? []
    : await ctx.tx.select().from(goalsKeyResult).where(and(eq(goalsKeyResult.organizationId, organizationId), inArray(goalsKeyResult.goalId, own.map(row => row.id))));
  const contributed = await ctx.tx.select({ goalId: goalsContributor.goalId, validFrom: goalsContributor.validFrom, validTo: goalsContributor.validTo }).from(goalsContributor)
    .where(and(eq(goalsContributor.organizationId, organizationId), eq(goalsContributor.personId, personId)));
  const reported = await ctx.tx.select({ goalId: goalsKeyResult.goalId, keyResultId: goalsKeyResult.id }).from(goalsKeyResult)
    .where(and(eq(goalsKeyResult.organizationId, organizationId), eq(goalsKeyResult.reporterPersonId, personId)));
  const others = [...new Set([...contributed.map(row => row.goalId), ...reported.map(row => row.goalId)])];
  const titles = await ctx.tx.select({ id: goalsGoal.id, title: goalsGoal.title }).from(goalsGoal)
    .where(and(eq(goalsGoal.organizationId, organizationId), or(eq(goalsGoal.accountablePersonId, personId), others.length > 0 ? inArray(goalsGoal.id, others) : undefined)));
  return {
    goals: own.map(row => ({
      id: row.id,
      cycleId: row.cycleId,
      state: row.state,
      visibility: row.visibility,
      title: row.title,
      description: row.description,
      ambition: row.ambition,
      startsOn: row.startsOn,
      dueOn: row.dueOn,
      weight: row.weight,
      cancelledOn: row.cancelledOn,
      cancelReason: row.cancelReason,
      acknowledgedAt: row.acknowledgedAt,
      disagreement: row.disagreementNote,
      definitionHistory: history.filter(entry => entry.goalId === row.id),
      keyResults: lines.filter(line => line.goalId === row.id).map(line => ({
        id: line.id,
        title: line.title,
        kind: line.kind,
        direction: line.direction,
        startValue: line.startValue,
        targetValue: line.targetValue,
        state: line.state,
      })),
    })),
    accountableFor: titles.filter(row => !others.includes(row.id)).map(row => ({ goalId: row.id, title: row.title })),
    contributorOf: contributed.map(row => ({ goalId: row.goalId, title: titles.find(item => item.id === row.goalId)?.title ?? null, from: row.validFrom, until: row.validTo })),
    reporterOf: reported.map(row => ({ goalId: row.goalId, keyResultId: row.keyResultId, title: titles.find(item => item.id === row.goalId)?.title ?? null })),
  };
}

export const privacy = [
  {
    activity: 'goals.person_goals',
    purposeKey: 'huvela.goals.privacy.person_goals',
    dataClasses: ['performance', 'directory'],
    tables: [goalsGoal, goalsKeyResult, goalsPlan, goalsContributor, goalsNamedViewer, goalsGoalDefinition, goalsPlanVersion, goalsBatch, goalsJourneyAction],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
    export: exportPersonGoals,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
