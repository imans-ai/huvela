import { z } from 'zod';
import { resolveInvoiceVariance } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.manage',
  input: z.strictObject({ varianceId: Id.schema, resolution: z.enum(['credit_requested', 'accepted', 'corrected_here', 'no_effect']) }),
  operation: resolveInvoiceVariance });
