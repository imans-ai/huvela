/**
 * Composition registration of operation group `promotions` of the `career` area: wires its
 * registries, port implementations, handlers, subscribers and due work. Run at boot by
 * `server/composition/career.ts`, in the group order.
 */
import { nominationRetention, promotionApproverMembers, promotionAuthority, promotionConditionsKind, promotionKind, promotionManage, promotionNominate, promotionRequest } from '../../areas/career';
import { registerCareerPayProposal, registerPromotionResults } from '../../areas/career/ports';
import { reviewPayProposal } from '../../areas/compensation';
import { basePay, validateBasePay } from '../../areas/pay';
import { registerAuthorityKind } from '../../areas/people';
import { RESULTS_READ, ratingScaleOf, recordUse, releasedResults } from '../../areas/performance';
import { authorize, profileHolders, registerCapability, registerInvolvementRule } from '../../kernel/access';
import { registerRequestType } from '../../kernel/approvals';
import { HuvelaError } from '../../kernel/errors';
import { subjectKinds } from '../../kernel/ids';
import { people } from '../../kernel/people-port';
import { registerItemClock } from '../../kernel/privacy';
import { getLegalEntity } from '../../kernel/structure';

export function register(): void {
  registerCareerPayProposal({
    async check(ctx, { relationshipId, targetJobId, date, proposal }) {
      const subject = await people(ctx).employment(ctx, { relationshipId });
      if (!subject) throw new HuvelaError('not_found');
      await authorize(ctx, { capability: 'huvela.pay.manage', classes: ['compensation'], subject });
      const { legalEntityId } = subject;
      const entity = await getLegalEntity(ctx, { id: legalEntityId });
      const before = await basePay(ctx, { relationshipId, date });
      const { value, issues } = await validateBasePay(ctx, { proposed: proposal, before: before.state === 'known' ? before.value : null,
        context: { relationshipId, legalEntityId, country: entity.country, effectiveDate: date, reason: { reasonClass: 'promotion' } } });
      if (issues.length) throw new HuvelaError('domain_rule_violated', { details: { rule: 'promotion_pay_invalid' } });
      await reviewPayProposal(ctx, { subject: { relationshipId, legalEntityId }, type: 'job_change', effectiveDate: date, reasonCode: 'promotion',
        changes: { assignment: { jobId: targetJobId }, base_pay: value } });
      return { pay: value };
    },
    async approvedBy(ctx, { relationshipId, legalEntityId, personIds }) {
      const holders = await profileHolders(ctx, { profile: 'compensation.compensation_specialist', subjects: [{ relationshipId, legalEntityId }], dataClass: 'compensation' });
      return holders.some(({ personId }) => personId !== null && personIds.includes(personId));
    },
  });
  registerPromotionResults({
    async check(ctx, { relationshipId, minimum }) {
      if (!ctx.can(RESULTS_READ)) return { state: 'unknown' };
      const result = (await releasedResults(ctx, { relationshipIds: [relationshipId], asOf: ctx.clock.now() })).get(relationshipId);
      if (!result || result.supersededBy) return { state: 'unknown' };
      if (result.contested) return { state: 'unknown', resultId: result.resultVersionId, contested: true };
      if (!result.band || !result.scaleVersionId) return { state: 'unknown' };
      const scale = await ratingScaleOf(ctx, result.scaleVersionId);
      const threshold = scale.labels.find(({ code }) => code === minimum);
      if (!threshold) return { state: 'unknown' };
      return { state: result.band.rank >= threshold.rank ? 'met' : 'not_met', resultId: result.resultVersionId };
    },
    async recordUse(ctx, { findingId, resultId }) {
      await recordUse(ctx, { resultVersionId: resultId, consumer: 'career', purpose: 'Promotion Conditions', reference: { kind: 'career_nomination_finding', id: findingId } });
    },
  });
  subjectKinds.register(promotionKind, 'career');
  subjectKinds.register(promotionConditionsKind, 'career');
  registerCapability(promotionManage, { owner: 'career', self: 'none', manager: 'none' });
  registerCapability(promotionNominate, { owner: 'career', self: 'write', manager: 'write' });
  registerInvolvementRule({ id: 'career.promotion_approver', subjectKind: promotionKind, capabilities: [promotionNominate],
    roles: { promotion_approver: ['employment'] }, members: promotionApproverMembers });
  registerRequestType(promotionRequest);
  registerAuthorityKind(promotionAuthority);
  registerItemClock(nominationRetention);
}
