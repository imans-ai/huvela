import { z } from 'zod';
import { openInvestigation } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: openInvestigation, input: z.strictObject({ id: Id.schema, team: z.array(Id.schema).min(1), method: z.string().trim().max(200).optional() }) });
