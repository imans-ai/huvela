import { z } from 'zod';
import { saveBudgetPlanFte } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.people_budget_plan.manage', input: z.object({ versionId: Id.schema, lineId: Id.schema, plannedFte: z.string() }), operation: saveBudgetPlanFte });
