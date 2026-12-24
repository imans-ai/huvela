import { z } from 'zod';
import { worktimeResultSettings } from '../../../../areas/worktime';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.time.configure', input: z.object({}), operation: worktimeResultSettings });
