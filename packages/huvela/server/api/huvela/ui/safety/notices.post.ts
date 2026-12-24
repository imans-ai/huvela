import { z } from 'zod';
import { recordAuthorityNotice, safetyCorrection } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: recordAuthorityNotice, input: z.strictObject({
  establishmentId: Id.schema, authority: z.string().trim().min(1), kind: z.enum(['notice', 'fine', 'embargo', 'interdiction']), receivedOn: LocalDate.schema,
  deadlines: z.array(LocalDate.schema).min(1), documents: z.array(Id.schema).optional(), corrections: z.array(safetyCorrection).min(1),
}) });
