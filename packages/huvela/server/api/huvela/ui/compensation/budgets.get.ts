import { z } from 'zod';
import { peopleBudgets } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.people_budget_plan.view', input: z.object({}), operation: peopleBudgets });
