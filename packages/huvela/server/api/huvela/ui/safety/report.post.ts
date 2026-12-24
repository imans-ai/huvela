import { z } from 'zod';
import { reportOccurrence } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.self.use', operation: reportOccurrence, input: z.strictObject({
  establishmentId: Id.schema, reportedAs: z.enum(['hurt', 'near_miss', 'hazard', 'damage', 'commuting', 'work_refusal']), account: z.string().trim().min(1).max(8000),
}) });
