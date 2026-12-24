import { z } from 'zod';
import { opportunitiesIHost } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.opportunities_host', input: z.object({}).strict(), operation: opportunitiesIHost });
