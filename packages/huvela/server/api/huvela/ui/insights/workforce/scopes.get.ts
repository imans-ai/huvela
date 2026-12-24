import { z } from 'zod';
import { WORKFORCE_VIEW, workforceScopes } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: WORKFORCE_VIEW, input: z.object({}), operation: workforceScopes });
