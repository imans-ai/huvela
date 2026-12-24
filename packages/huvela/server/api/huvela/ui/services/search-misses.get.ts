import { z } from 'zod';
import { recentSearchMisses } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.services.report', input: z.object({}), operation: recentSearchMisses });
