import { z } from 'zod';
import { safetyProfile } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

const input = z.object({ establishmentId: Id.schema.optional(), date: LocalDate.schema.optional() });
const read = defineQuery('safety.profileScreen', (ctx, { establishmentId, date }: z.infer<typeof input>) => (
  establishmentId && date ? safetyProfile(ctx, { establishmentId, date }) : Promise.resolve(null)
));

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input, operation: read });
