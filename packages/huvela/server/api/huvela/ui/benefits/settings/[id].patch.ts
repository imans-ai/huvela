import { z } from 'zod';
import { renameBenefitPlan } from '../../../../../areas/benefits';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.benefits.configure',
  input: z.object({ id: Id.schema, name: z.string().trim().min(1).max(160) }),
  operation: renameBenefitPlan,
});
