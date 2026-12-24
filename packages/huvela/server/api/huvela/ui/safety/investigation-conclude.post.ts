import { z } from 'zod';
import { concludeInvestigation, safetyControls } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: concludeInvestigation, input: z.strictObject({
  id: Id.schema,
  timeline: z.array(z.strictObject({ on: LocalDate.schema, fact: z.string().trim().min(1) })).min(1),
  evidence: z.array(Id.schema).optional(),
  causes: z.array(z.strictObject({ level: z.enum(['immediate', 'underlying', 'organisational']), barrier: z.enum(safetyControls), factor: z.string().trim().min(1), text: z.string().trim().min(1) })).min(1),
  conclusion: z.string().trim().min(1), measures: z.string().trim().min(1),
}) });
