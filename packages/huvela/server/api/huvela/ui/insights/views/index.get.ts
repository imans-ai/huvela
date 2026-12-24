import { z } from 'zod';
import { EXPLORE, views } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: EXPLORE, input: z.object({}).strict(), operation: views });
