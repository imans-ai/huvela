import { z } from 'zod';
import { createRepresentativeBoard } from '../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.boards_manage', operation: createRepresentativeBoard,
  input: z.object({ name: z.string().max(120), bodyKind: z.string().max(100), legalEntityId: Id.schema, establishmentId: Id.schema.nullish() }),
});
