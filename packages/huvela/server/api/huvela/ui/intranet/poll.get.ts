import { z } from 'zod';
import { poll } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.view', input: z.object({ publicationId: Id.schema }), operation: poll,
});
