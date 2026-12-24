import { and, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import { SELECTION_ACTIVITY } from '../candidacies/kinds';
import { recruitingCandidacy } from '../candidacies/schema';
import { recruitingOffer, recruitingOfferRevision } from './schema';

export const privacy = [{
  activity: 'recruiting.offers',
  purposeKey: 'huvela.recruiting.offers.privacy',
  dataClasses: ['recruitment', 'candidate_pay'],
  tables: [recruitingOffer, recruitingOfferRevision],
  legalBasis: 'contract',
  retention: SELECTION_ACTIVITY,
  // Offer records follow the owning selection record on disposal.
  async export(ctx, personId) {
    const organization = ctx.organization.id;
    return ctx.tx.select({ id: recruitingOffer.id, state: recruitingOffer.state, responseAt: recruitingOffer.responseAt,
      revision: recruitingOfferRevision.revision, terms: recruitingOfferRevision.terms })
      .from(recruitingOffer)
      .innerJoin(recruitingCandidacy, and(eq(recruitingCandidacy.organizationId, organization), eq(recruitingCandidacy.id, recruitingOffer.candidacyId)))
      .innerJoin(recruitingOfferRevision, and(eq(recruitingOfferRevision.organizationId, organization), eq(recruitingOfferRevision.offerId, recruitingOffer.id)))
      .where(and(eq(recruitingOffer.organizationId, organization), eq(recruitingCandidacy.personId, personId)));
  },
}] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
