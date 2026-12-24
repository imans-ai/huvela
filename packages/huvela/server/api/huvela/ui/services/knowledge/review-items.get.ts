import { z } from 'zod';
import { reviewItems } from '../../../../../areas/services';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.handle', input: z.object({}), operation: reviewItems });
