import { z } from 'zod';
import { saveRule } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.exposure_manage', input: z.object({
  code: z.string().trim().min(1).max(80), kind: z.enum(['training', 'equipment', 'instruction']), target: z.string().trim().min(1).max(100),
  from: LocalDate.schema, establishmentId: Id.schema, intervalDays: z.number().int().positive().optional(),
}).transform(({ establishmentId, ...rule }) => ({ ...rule, predicates: [{ kind: 'establishment' as const, values: [establishmentId] }] })), operation: saveRule });
