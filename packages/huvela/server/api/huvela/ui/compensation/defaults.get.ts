import { z } from 'zod';
import { compensationSettings } from '../../../../areas/compensation';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.compensation.configure', input: z.object({}), operation: compensationSettings });
