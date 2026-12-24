import { z } from 'zod';
import { programRegistrationSettings } from '../../../../areas/timeclock';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.timeclock.register', input: z.object({}), operation: programRegistrationSettings });
