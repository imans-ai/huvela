import { z } from 'zod';
import { PLANS_MANAGE, openActionPlan } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: PLANS_MANAGE,
  input: z.object({
    title: z.string().trim().min(1).max(200), ownerPersonId: Id.schema, baselineResultId: Id.schema,
    finding: z.string().trim().min(1).max(2000), hypothesis: z.string().trim().max(2000).optional(),
    expectedEffect: z.object({ target: z.number() }).optional(), reviewOn: LocalDate.schema,
  }),
  operation: openActionPlan,
});
