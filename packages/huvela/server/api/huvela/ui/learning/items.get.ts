import { z } from 'zod';
import { item } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({ itemId: Id.schema }), operation: item });
