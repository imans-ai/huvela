import { z } from 'zod';
import { certificateReviewSettings } from '../../../../areas/time-off';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.configure', input: z.object({}), operation: certificateReviewSettings });
