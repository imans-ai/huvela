import { z } from 'zod';
import { invoiceVariances } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.view', input: z.object({ invoiceId: Id.schema.optional() }), operation: invoiceVariances });
