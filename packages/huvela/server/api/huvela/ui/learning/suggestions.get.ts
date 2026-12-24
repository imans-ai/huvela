import { z } from 'zod';
import { suggestions } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', input: z.object({}), operation: suggestions });
