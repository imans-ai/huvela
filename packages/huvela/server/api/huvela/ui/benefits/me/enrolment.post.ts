import { z } from 'zod';
import { requestMyEnrolment } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.self', input: z.strictObject({ relationshipId: Id.schema, planId: Id.schema,
  option: z.string().max(40), quoteToken: z.string().regex(/^[a-f0-9]{64}$/),
}), operation: requestMyEnrolment });
