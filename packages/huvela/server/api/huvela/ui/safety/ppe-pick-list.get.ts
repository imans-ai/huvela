import { z } from 'zod';
import { ppeToIssue } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({ permission: 'huvela.safety.equipment_issue', input: z.object({ establishmentId: Id.schema, asOf: LocalDate.schema }), operation: ppeToIssue });
