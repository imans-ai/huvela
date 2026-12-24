import { z } from 'zod';
import { sessionsITeach } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.teach', input: z.object({ sessionId: Id.schema.optional() }), operation: sessionsITeach });
