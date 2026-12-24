import { z } from 'zod';
import { benefitLapseReviews } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.view', input: z.object({ legalEntityId: Id.schema.optional() }), operation: benefitLapseReviews });
