import { z } from 'zod';
import { remind } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({ issuanceId: Id.schema }).transform(input => ({ ...input, scope: 'team' as const })), operation: remind });
