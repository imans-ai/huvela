import { z } from 'zod';
import { adaptationPlanDetail } from '../../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.adaptation_manage', input: z.object({ planId: Id.schema }), operation: adaptationPlanDetail });
