/**
 * Composition registration of operation group `observations` of the `competencies` area: its
 * subject kinds, the reach of direct assessments and the notification to the assessed person. Run
 * at boot by `server/composition/competencies.ts`. The ports this group declares
 * (`registerReviewConclusionWatch` for `performance`, `registerCertificationReader` for `learning`)
 * are answered from those modules' composition files.
 */
import { competencyVersionsAt, observe, registerObservations } from '../../areas/competencies';
import { completedItemCompetencies, trainingCompleted } from '../../areas/learning';
import { registerItemCompetencies } from '../../areas/learning/ports';
import { subscribe } from '../../kernel/outbox';

export function register(): void {
  registerObservations();
  registerItemCompetencies((ctx, ids) => competencyVersionsAt(ctx, ids, ctx.clock.now()));
  subscribe(trainingCompleted, {
    name: 'competencies.observeCompletedTraining',
    async handle(ctx, { data }) {
      const completed = await completedItemCompetencies(ctx, data.trainingRecordId);
      if (!completed) return;
      for (const competencyVersionId of completed.competencyVersionIds) await observe(ctx, {
        personId: completed.personId, competencyVersionId, source: 'learning_completed',
        ref: { kind: 'learning.training_record', id: data.trainingRecordId }, observedOn: completed.completedOn,
      });
    },
  });
}
