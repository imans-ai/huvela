import { z } from 'zod';
import { dismiss } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: dismiss, input: z.object({ id: Id.schema, reason: z.string().trim().min(1) }) });
