import { z } from 'zod';
import { occurrences } from '../../../../areas/safety';
import { defineHuvelaRoute, defineQuery } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const input = z.object({ id: Id.schema.optional() });
const triageRegister = defineQuery('safety.triageRegister', (ctx, { id }: z.infer<typeof input>) => occurrences(ctx, { role: 'triager', id }));
export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', input, operation: triageRegister });
