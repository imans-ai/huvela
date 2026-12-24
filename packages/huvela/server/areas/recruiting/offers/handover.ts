import { cancelDraftForHiring, insertDraft, relationshipsOf } from '../../people';
import type { HandoverInput, OfferHandover } from './ports';
import { refuse } from './terms';

export function draftOf(input: HandoverInput) {
  const { terms } = input;
  return {
    personId: input.personId,
    legalEntityId: terms.legalEntityId,
    kind: terms.kind,
    start: terms.start,
    contractTerms: terms.contractTerms ?? undefined,
    facts: {
      base_pay: { amount: terms.amount, currency: terms.currency, payUnit: terms.payPeriod === 'month' ? 'monthly' : terms.payPeriod === 'hour' ? 'hourly' : 'annual' },
      assignment: { unitId: terms.unitId, jobId: terms.jobId, positionId: terms.positionId },
      work_setting: { establishmentId: terms.establishmentId, arrangement: terms.establishmentId ? 'on_site' : 'remote' },
      cost_allocation: terms.costCentreId ? { shares: [{ costCentreId: terms.costCentreId, share: '1' }] } : {},
      reporting_line: {},
    },
  };
}

export const peopleOfferHandover: OfferHandover = {
  async start(ctx, input) {
    // The Offer is locked by its owning command; a stable id also lets the adapter identify retries.
    const id = input.offerId;
    const existing = (await relationshipsOf(ctx, { personId: input.personId })).find(relationship => relationship.id === id);
    if (existing) return { relationshipId: id, caseId: null };
    const drafted = await insertDraft(ctx, { ...draftOf(input), id });
    return { relationshipId: drafted.relationship.id, caseId: null };
  },
  async amend() {
    throw refuse('domain_rule_violated', 'hire_amendment_unavailable');
  },
  async cancel(ctx, input) {
    await cancelDraftForHiring(ctx, { relationshipId: input.relationshipId, reason: input.reason });
    return { relationshipId: input.relationshipId, caseId: null };
  },
};
