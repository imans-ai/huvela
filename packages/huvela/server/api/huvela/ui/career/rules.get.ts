import { z } from 'zod';
import { eligibilityRules } from '../../../../areas/career';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.career.configure', input: z.object({}), operation: eligibilityRules });
