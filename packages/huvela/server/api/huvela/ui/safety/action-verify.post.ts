import { z } from 'zod';
import { verifyAction } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: verifyAction, input: z.strictObject({ id: Id.schema, result: z.enum(['effective', 'partial', 'ineffective']), successorDueOn: LocalDate.schema.optional() }) });
