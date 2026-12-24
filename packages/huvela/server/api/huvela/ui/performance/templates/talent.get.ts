import { z } from 'zod';
import { talentDefinitions } from '../../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.configure', input: z.object({}), operation: talentDefinitions });
