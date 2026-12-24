import { z } from 'zod';
import { requirementMatrix } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ establishmentId: Id.schema, date: LocalDate.schema }), operation: requirementMatrix });
