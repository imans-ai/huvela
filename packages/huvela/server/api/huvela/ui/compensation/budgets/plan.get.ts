import { z } from 'zod';
import { budgetPlanLines } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.people_budget_plan.view', input: z.object({ versionId: Id.schema }), operation: budgetPlanLines });
