import { z } from 'zod';
import { catalogue } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({}), operation: catalogue });
