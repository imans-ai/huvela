import { z } from 'zod';
import { sessionRoster } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({ sessionId: Id.schema }), operation: sessionRoster });
