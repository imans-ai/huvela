import { z } from 'zod';
import { requirementRules } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ date: LocalDate.schema }), operation: requirementRules });
