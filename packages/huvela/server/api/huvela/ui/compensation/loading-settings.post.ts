import { z } from 'zod';
import { saveLoadingAssumption } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const decimal = z.string().regex(/^\d{1,15}(\.\d{1,6})?$/);
export default defineHuvelaRoute({
  permission: 'huvela.compensation.configure',
  input: z.object({
    legalEntityId: Id.schema, name: z.string().trim().min(1).max(160), from: LocalDate.schema, currency: z.string().regex(/^[A-Z]{3}$/),
    rate: decimal, fixedMonthly: decimal, paymentsPerYear: z.number().int().min(12).max(24), reason: z.string().trim().max(1000).optional(),
  }),
  operation: saveLoadingAssumption,
});
