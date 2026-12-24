import { z } from 'zod';
import { meetingDefaults } from '../../../../areas/performance';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.performance.participate', input: z.object({}), operation: meetingDefaults });
