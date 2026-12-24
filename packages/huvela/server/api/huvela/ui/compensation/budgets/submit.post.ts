import { z } from 'zod';
import { submitBudget } from '../../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.people_budget.manage', input: z.object({ versionId: Id.schema }), operation: submitBudget });
