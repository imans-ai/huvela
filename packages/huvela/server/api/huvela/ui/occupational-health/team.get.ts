import { z } from 'zod';
import { teamSafety } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.team.use', input: z.object({}), operation: teamSafety });
