import { z } from 'zod';
import { catalogSearch } from '../../../../areas/services';
import { defineHuvelaRoute } from '../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.self.use', input: z.object({ text: z.string().max(100) }), operation: catalogSearch });
