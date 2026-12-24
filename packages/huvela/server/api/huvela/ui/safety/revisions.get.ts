import { z } from 'zod';
import { previewGroupRevision } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const input = z.object({ groupId: Id.schema.optional(), groupVersionId: Id.schema.optional(), date: LocalDate.schema.optional() });
const read = defineQuery('safety.revisionScreen', (ctx, { groupId, groupVersionId, date }: z.infer<typeof input>) => (
  groupId && groupVersionId && date ? previewGroupRevision(ctx, { groupId, groupVersionId, date }) : Promise.resolve(null)
));

export default defineHuvelaRoute({ permission: 'huvela.safety.exposure_manage', input, operation: read });
