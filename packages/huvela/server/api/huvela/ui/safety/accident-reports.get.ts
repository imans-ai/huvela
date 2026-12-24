import { z } from 'zod';
import { accidentReports } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const input = z.object({ id: Id.schema.optional(), occurrenceId: Id.schema.optional() });
export default defineHuvelaRoute({ permission: 'huvela.safety.occurrences_manage', input, operation: accidentReports });
