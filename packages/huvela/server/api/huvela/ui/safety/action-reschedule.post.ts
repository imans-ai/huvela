import { z } from 'zod';
import { rescheduleAction } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: rescheduleAction, input: z.strictObject({ id: Id.schema, dueOn: LocalDate.schema, reason: z.string().trim().optional() }) });
