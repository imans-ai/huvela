import { z } from 'zod';
import { listIndicators } from '../../../../areas/goals';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.goals.use', input: z.strictObject({}), operation: listIndicators });
