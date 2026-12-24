import { z } from 'zod';
import { learningWorklists } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({}), operation: learningWorklists });
