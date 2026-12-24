import { z } from 'zod';
import { learningRules } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.configure', input: z.object({}), operation: learningRules });
