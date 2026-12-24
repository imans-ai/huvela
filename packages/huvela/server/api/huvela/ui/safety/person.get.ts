import { z } from 'zod';
import { personExposure } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.view', input: z.object({ personId: Id.schema, date: LocalDate.schema.optional() }), operation: personExposure });
