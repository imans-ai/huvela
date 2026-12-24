import { z } from 'zod';
import { closeOccurrence } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', operation: closeOccurrence, input: z.strictObject({ id: Id.schema }) });
