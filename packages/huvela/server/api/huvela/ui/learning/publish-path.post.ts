import { z } from 'zod';
import { publishPathVersion } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.manage', input: z.object({ pathId: Id.schema }), operation: publishPathVersion });
