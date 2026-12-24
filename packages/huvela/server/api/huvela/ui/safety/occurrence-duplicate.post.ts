import { z } from 'zod';
import { markDuplicate } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: markDuplicate, input: z.strictObject({ id: Id.schema, duplicateOf: Id.schema }) });
