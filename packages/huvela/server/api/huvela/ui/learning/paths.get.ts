import { paths } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { z } from 'zod';

export default defineHuvelaRoute({ permission: 'huvela.learning.view', input: z.object({}), operation: paths });
