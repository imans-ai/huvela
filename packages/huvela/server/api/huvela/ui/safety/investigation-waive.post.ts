import { z } from 'zod';
import { waiveInvestigation } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: waiveInvestigation, input: z.strictObject({ id: Id.schema, reason: z.string().trim().min(1) }) });
