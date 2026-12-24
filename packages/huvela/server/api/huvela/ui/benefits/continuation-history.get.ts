import { z } from 'zod';
import { continuationPaymentHistory } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.view', input: z.object({ offerId: Id.schema }), operation: continuationPaymentHistory });
