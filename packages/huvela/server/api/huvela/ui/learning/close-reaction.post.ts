import { z } from 'zod';
import { closeReaction } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({ itemVersionId: Id.schema }), operation: closeReaction });
