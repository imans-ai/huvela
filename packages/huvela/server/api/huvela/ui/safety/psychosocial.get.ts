import { z } from 'zod';
import { psychosocial } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.psychosocial_manage', operation: psychosocial.listAssessments, input: z.object({}) });
