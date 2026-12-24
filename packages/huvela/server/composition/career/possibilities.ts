/**
 * Composition registration of operation group `possibilities` of the `career` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { careerLinkKind, targetJobStatus } from '../../areas/career';
import { registerCareerPossibilityPorts } from '../../areas/career/ports';
import { disclosedJobRange } from '../../areas/compensation';
import { RESULTS_READ, releasedResults } from '../../areas/performance';
import { registerObjectiveReferenceKind } from '../../areas/performance/ports';
import { registerPortImplementation } from '../../kernel/country';
import { subjectKinds } from '../../kernel/ids';
import { brMobilityNotices } from '../../packs/br/career';
import { genericMobilityNotices } from '../../packs/generic/career';

export function register(): void {
  registerCareerPossibilityPorts({
    payDisclosure: disclosedJobRange,
    async performanceResults(ctx, { relationshipId }) {
      if (!ctx.can(RESULTS_READ)) return { state: 'unknown' };
      const result = (await releasedResults(ctx, { relationshipIds: [relationshipId], asOf: ctx.clock.now() })).get(relationshipId);
      return result && !result.contested && !result.supersededBy
        ? { state: 'released', references: [result.resultVersionId] }
        : { state: 'unknown' };
    },
  });
  subjectKinds.register(careerLinkKind, 'career');
  registerPortImplementation(brMobilityNotices, genericMobilityNotices);
  registerObjectiveReferenceKind({ key: 'career.target_job', labelKey: 'huvela.career_possibilities.target_job', picker: 'career.target_job',
    status: (ctx, { personId, ref }) => targetJobStatus(ctx, personId, ref) });
}
