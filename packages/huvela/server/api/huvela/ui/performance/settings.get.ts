import { z } from 'zod';
import { performanceSettings } from '../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.configure', input: z.object({}), operation: performanceSettings });
