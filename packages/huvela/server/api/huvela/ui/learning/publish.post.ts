import { z } from 'zod';
import { publishItemVersion } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.manage', input: z.object({ itemId: Id.schema }), operation: publishItemVersion });
