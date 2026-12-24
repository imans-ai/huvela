import { z } from 'zod';
import { pending } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({}).transform(() => ({ scope: 'team' as const })), operation: pending });
