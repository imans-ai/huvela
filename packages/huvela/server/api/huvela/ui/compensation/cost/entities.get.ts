import { z } from 'zod';
import { costEntities } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.people_cost.view', input: z.object({}), operation: costEntities });
