import { z } from 'zod';
import { reportOnBehalf } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.team.use', operation: reportOnBehalf, input: z.strictObject({
  establishmentId: Id.schema, relationshipId: Id.schema, reportedAs: z.enum(['hurt', 'near_miss', 'hazard', 'damage', 'commuting', 'work_refusal']), account: z.string().trim().min(1).max(8000),
}) });
