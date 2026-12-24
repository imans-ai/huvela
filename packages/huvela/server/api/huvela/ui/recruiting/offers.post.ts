import { z } from 'zod';
import {
  authoriseOfferDirectly, draftOffer, recordOfferResponse, reviseOffer, sendOffer, submitOffer, voidOffer, withdrawOffer,
} from '../../../../areas/recruiting';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const terms = {
  amount: z.string().max(32), start: LocalDate.schema, expiresOn: LocalDate.schema,
  extras: z.string().max(2000).nullish(), conditions: z.string().max(2000).nullish(),
};
const id = Id.schema;
const existing = { id, version: z.number().int().positive() };
const reason = z.string().trim().min(1).max(1000);
const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('draft'), candidacyId: id, slotId: id, ...terms }),
  z.object({ action: z.literal('revise'), ...existing, ...terms }),
  z.object({ action: z.literal('submit'), ...existing }),
  z.object({ action: z.literal('authorise'), ...existing }),
  z.object({ action: z.literal('send'), ...existing }),
  z.object({ action: z.literal('accept'), ...existing, revision: z.number().int().positive(), means: z.enum(['signed_copy', 'candidate_message']), name: z.string().max(255), pdf: z.base64().max(7_000_000) }),
  z.object({ action: z.literal('decline'), ...existing, revision: z.number().int().positive(), reason }),
  z.object({ action: z.literal('withdraw'), ...existing, reason }),
  z.object({ action: z.literal('void'), ...existing, reason, initiator: z.enum(['organization', 'candidate']) }),
]);

// The route dispatches to the same commands as server callers.
export default defineHuvelaRoute({ permission: 'huvela.recruiting.offers_manage', input,
  operation: defineCommand('recruiting.offerAction', async (ctx, action: z.infer<typeof input>) => {
    const options = 'version' in action ? { expectedVersion: action.version } : {};
    switch (action.action) {
      case 'draft': return draftOffer(ctx, action);
      case 'revise': return reviseOffer(ctx, action, options);
      case 'submit': return submitOffer(ctx, action, options);
      case 'authorise': return authoriseOfferDirectly(ctx, action, options);
      case 'send': return sendOffer(ctx, action, options);
      case 'accept': return recordOfferResponse(ctx, { ...action, outcome: 'accepted', evidence: { name: action.name, bytes: Buffer.from(action.pdf, 'base64') } }, options);
      case 'decline': return recordOfferResponse(ctx, { ...action, outcome: 'declined' }, options);
      case 'withdraw': return withdrawOffer(ctx, action, options);
      case 'void': return voidOffer(ctx, action, options);
    }
  }),
});
