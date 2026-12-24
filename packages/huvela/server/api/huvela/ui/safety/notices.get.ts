import { z } from 'zod';
import { notices } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', operation: notices, input: z.object({}) });
