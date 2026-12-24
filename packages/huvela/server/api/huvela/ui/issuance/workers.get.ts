import { z } from 'zod';
import { workers } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.issuance.perform', input: z.object({ text: z.string().max(100) }), operation: workers });
