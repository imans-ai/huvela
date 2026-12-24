import { z } from 'zod';
import { intakeQueue } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input: z.object({ after: Id.schema.optional() }), operation: intakeQueue });
