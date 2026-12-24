import { z } from 'zod';
import { causeFactorOptions } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: causeFactorOptions, input: z.object({}) });
