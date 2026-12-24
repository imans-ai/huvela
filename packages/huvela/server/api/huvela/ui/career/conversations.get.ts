import { z } from 'zod';
import { conversations } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({ relationshipId: Id.schema }), operation: conversations });
