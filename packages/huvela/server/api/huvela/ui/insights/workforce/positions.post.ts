import { z } from 'zod';
import { createPlannedPositions } from '../../../../../areas/insights';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.org.manage',
  input: z.object({
    versionId: Id.schema, month: LocalDate.schema, lineIds: z.array(Id.schema).min(1).max(500),
    scope: z.union([z.object({ kind: z.literal('organization') }), z.object({ kind: z.enum(['legal_entity', 'unit', 'establishment']), id: Id.schema })]),
  }),
  operation: createPlannedPositions,
});
