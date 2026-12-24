import { z } from 'zod';
import { pending } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.issuance.pending_view', input: z.object({ olderThanDays: z.coerce.number().int().min(0).max(365).optional() }).transform(query => ({ ...query, scope: 'counter' as const })), operation: pending });
