import { z } from 'zod';
import { teamLearning } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.team', input: z.object({}), operation: teamLearning });
