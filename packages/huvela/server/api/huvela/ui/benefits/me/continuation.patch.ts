import { z } from 'zod';
import { recordContinuationAnswer } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.self',
  input: z.strictObject({ offerId: Id.schema, answer: z.enum(['accepted', 'declined']) }), operation: recordContinuationAnswer });
