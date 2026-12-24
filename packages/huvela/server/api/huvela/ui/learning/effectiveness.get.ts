import { z } from 'zod';
import { effectiveness } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({ itemId: Id.schema, sessionId: Id.schema.optional() }), operation: effectiveness });
