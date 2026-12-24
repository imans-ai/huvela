import { z } from 'zod';
import { continuationWorklist } from '../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.benefits.view', input: z.object({ after: Id.schema.optional() }), operation: continuationWorklist });
