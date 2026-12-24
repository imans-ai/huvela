import { z } from 'zod';
import { committee } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.safety.committee_view', input: z.object({}), operation: committee });
