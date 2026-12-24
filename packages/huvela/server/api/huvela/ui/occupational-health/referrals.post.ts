import { z } from 'zod';
import { examReferral } from '../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.view', input: z.object({ examId: Id.schema }), operation: examReferral });
