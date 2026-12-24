import { z } from 'zod';
import { publishGroupRevision } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.safety.exposure_manage',
  input: z.object({ groupId: Id.schema, groupVersionId: Id.schema, date: LocalDate.schema, exclusions: z.array(Id.schema).optional(), riskChange: z.boolean().optional() }),
  operation: publishGroupRevision,
});
