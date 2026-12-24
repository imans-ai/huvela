import { z } from 'zod';
import { mentoring } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.request', input: z.object({}).strict(), operation: mentoring });
