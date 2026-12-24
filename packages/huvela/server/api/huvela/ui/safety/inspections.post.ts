import { z } from 'zod';
import { recordInspection, safetyCorrection } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const input = z.strictObject({
  establishmentId: Id.schema, environmentId: Id.schema.optional(), on: LocalDate.schema,
  items: z.array(z.strictObject({ label: z.string().trim().min(1), result: z.enum(['ok', 'not_ok', 'not_applicable']), photos: z.array(Id.schema).optional(), correction: safetyCorrection.optional() })).min(1).max(50),
});

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: recordInspection, input });
