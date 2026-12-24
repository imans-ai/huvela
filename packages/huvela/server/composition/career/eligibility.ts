/**
 * Composition registration of operation group `eligibility` of the `career` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { eligibilityExceptionKind, eligibilityExceptionType, eligibilityRulesKind, internalEligibility } from '../../areas/career';
import { registerEligibilitySource } from '../../areas/career/ports';
import { ASSIGNMENT_GROUP, factsMany } from '../../areas/people';
import { internalPostingScope } from '../../areas/recruiting';
import { registerInternalEligibility } from '../../areas/recruiting/ports';
import { registerRequestType } from '../../kernel/approvals';
import { subjectKinds } from '../../kernel/ids';
import { TimeZone, today } from '../../kernel/time';

export function register(): void {
  subjectKinds.register(eligibilityExceptionKind, 'career');
  subjectKinds.register(eligibilityRulesKind, 'career');
  registerRequestType(eligibilityExceptionType);
  registerEligibilitySource({ posting: internalPostingScope, async employment(ctx, relationshipId, date) {
    const facts = (await factsMany(ctx, { relationshipIds: [relationshipId], date, groups: [ASSIGNMENT_GROUP] })).get(relationshipId);
    const job = facts?.groups[ASSIGNMENT_GROUP];
    return { jobFrom: job?.state === 'known' ? job.from : null, trialOver: null, underNotice: null };
  } });
  registerInternalEligibility({ async check(ctx, input) {
    const date = today(ctx.clock, TimeZone.parse('UTC'));
    const results = await Promise.all(input.relationshipIds.map(relationshipId => internalEligibility(ctx, { relationshipId, postingId: input.postingVersionId, date })));
    return results.find(result => result.status === 'eligible') ?? results.find(result => result.status === 'not_eligible') ?? { status: 'hidden' };
  } });
}
