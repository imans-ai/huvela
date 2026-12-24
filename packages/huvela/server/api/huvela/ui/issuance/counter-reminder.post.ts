import { z } from 'zod';
import { remind } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.issuance.pending_view', input: z.object({ issuanceId: Id.schema }).transform(input => ({ ...input, scope: 'counter' as const })), operation: remind });
