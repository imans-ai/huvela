import { adoptFromHiring } from '../../areas/competencies';
import { recruitingHandover } from '../../areas/journeys';
import { relationshipCancelled } from '../../areas/people';
import {
  authorizeOfferDocument, closeCancelledHire, draftOf, expireOffer, offerExpiry, offerFields, offerKind, offerRequestType,
  offerSettingsKind, talentProfile,
} from '../../areas/recruiting';
import { registerOfferHandover } from '../../areas/recruiting/ports';
import { registerRequestType } from '../../kernel/approvals';
import { registerMergeField, registerSubjectAuthorizer } from '../../kernel/documents';
import { HuvelaError } from '../../kernel/errors';
import { subjectKinds } from '../../kernel/ids';
import { subscribe } from '../../kernel/outbox';
import { registerWorkHandler } from '../../kernel/scheduler';
import { TimeZone, today } from '../../kernel/time';

export function register(): void {
  subjectKinds.register(offerKind, 'recruiting');
  subjectKinds.register(offerSettingsKind, 'recruiting');
  registerRequestType(offerRequestType);
  registerMergeField(...offerFields);
  registerSubjectAuthorizer(offerKind, authorizeOfferDocument);
  registerWorkHandler(offerExpiry, (ctx, work) => expireOffer(ctx, work.payload));
  subscribe(relationshipCancelled, { name: 'recruiting.closeCancelledHire', handle: (ctx, event) => closeCancelledHire(ctx, event.data.relationshipId) });
  registerOfferHandover({
    async start(ctx, input) {
      const target = await recruitingHandover.start(ctx, { ...draftOf(input), offerId: input.offerId, revision: input.revision,
        hiringManagerPersonId: input.hiringManagerPersonId, documentIds: input.documentIds });
      const profile = await talentProfile(ctx, { personId: input.personId }).catch((error: unknown) => {
        if (HuvelaError.is(error, 'not_found') || HuvelaError.is(error, 'no_permission') || HuvelaError.is(error, 'no_access')) return null;
        throw error;
      });
      if (profile?.tags?.length) await adoptFromHiring(ctx, { personId: input.personId, tags: profile.tags,
        ref: { kind: 'recruiting.handover', id: input.offerId }, observedOn: today(ctx.clock, TimeZone.utc) });
      return target;
    },
    amend: (ctx, input) => recruitingHandover.amend(ctx, { offerId: input.offerId, revision: input.revision, start: input.terms.start,
      hiringManagerPersonId: input.hiringManagerPersonId, documentIds: input.documentIds }),
    cancel: (ctx, input) => recruitingHandover.cancel(ctx, input),
  });
}
