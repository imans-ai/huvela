import { z } from 'zod';
import { actions } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', operation: actions, input: z.object({ status: z.enum(['open', 'closed', 'all']).optional() }) });
