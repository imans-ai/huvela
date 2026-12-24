import { z } from 'zod';
import { certificate } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({ recordId: Id.schema }), operation: certificate });
