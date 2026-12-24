import { z } from 'zod';
import { sessionRoster } from '../../../../areas/learning';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const teachingRoster = defineQuery('learning.teachingRoster', (ctx, input: { sessionId: Id }) => sessionRoster(ctx, { ...input, teachingOnly: true }));
export default defineHuvelaRoute({ permission: 'huvela.learning.teach', input: z.object({ sessionId: Id.schema }), operation: teachingRoster });
