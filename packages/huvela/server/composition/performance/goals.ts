import { resultsFor } from '../../areas/goals';
import { type GoalsSource, registerGoalsSource } from '../../areas/performance/ports';

export const goalsSourceAdapter: GoalsSource = {
  async assessmentSnapshot(ctx, { relationshipId, period }) {
    const cycles = await resultsFor(ctx, { subject: { relationshipId }, period, allowProvisional: true, detail: 'summary' });
    return {
      goals: cycles.flatMap(({ goals }) => goals.map(({ ref, title, attainment, weight, final }) => ({ ref, title, attainment, weight, final }))),
      context: cycles.flatMap(({ context }) => context.map(({ goalId, title }) => ({ ref: goalId, title }))),
    };
  },
};

/** This adapter is wired with the Goals read capabilities of the review launch actor. */
export function register(): void {
  registerGoalsSource(goalsSourceAdapter);
}
