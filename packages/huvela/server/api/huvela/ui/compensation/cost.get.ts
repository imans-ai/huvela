import { z } from 'zod';
import { peopleCostScreen } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.people_cost.view',
  input: z.object({ from: LocalDate.schema, to: LocalDate.schema, legalEntityId: Id.schema.optional(), basis: z.enum(['contractual', 'actual']), groupBy: z.enum(['unit', 'cost_centre', 'organization']) }).transform(({ from, to, legalEntityId, ...options }) => ({ ...options, period: { from, to }, ...(legalEntityId ? { population: { legalEntityId } } : {}) })),
  operation: peopleCostScreen,
});
