import { z } from 'zod';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { search } from '../../../../kernel/nav';

/** GET /api/huvela/ui/nav/search?text=…&groups=a,b — the viewer's results from every search source, grouped by source. */
export default defineHuvelaRoute({
  permission: 'huvela.self.use',
  input: z.object({
    text: z.string().max(1000).default(''),
    groups: z.string().max(1000).optional().transform(value => value?.split(',').map(key => key.trim()).filter(key => key !== '')),
  }),
  operation: search,
});
