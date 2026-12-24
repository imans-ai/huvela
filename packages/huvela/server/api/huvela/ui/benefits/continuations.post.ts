import { z } from 'zod';
import { continuationReviewInput, openContinuation } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.benefits.manage', input: z.strictObject({
  offerId: Id.schema, outcome: z.enum(['offered', 'not_applicable']), reason: z.string().trim().min(1).max(1000),
  letterId: Id.schema.optional(), deliveredOn: LocalDate.schema.optional(), deliveryReference: z.string().trim().max(160).optional(),
  review: continuationReviewInput.optional(),
}), operation: openContinuation });
