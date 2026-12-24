import { z } from 'zod';
import { complianceMatrix } from '../../../../areas/learning';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.learning.compliance', input: z.object({ date: LocalDate.schema, establishmentId: Id.schema.optional(), unitId: Id.schema.optional() }), operation: complianceMatrix });
