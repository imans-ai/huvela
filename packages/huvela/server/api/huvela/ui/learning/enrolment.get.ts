import { z } from 'zod';
import { enrolment } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.learning.my_records', operation: enrolment,
  input: z.object({ enrolmentId: Id.schema }).transform(input => ({ ...input, lens: 'self' as const })) });
