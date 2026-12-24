import { z } from 'zod';
import { continuationReviewInput, generateContinuationLetter } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.manage', input: z.strictObject({
  offerId: Id.schema, templateId: Id.schema, review: continuationReviewInput,
}), operation: generateContinuationLetter });
