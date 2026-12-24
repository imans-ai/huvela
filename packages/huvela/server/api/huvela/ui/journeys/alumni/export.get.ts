import { z } from 'zod';
import { exportAlumni } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.alumni.manage', input: z.object({ reason: z.string().trim().min(1).max(500), legalEntityId: Id.schema.optional(), interest: z.enum(['news', 'openings', 'rehire_contact']).optional() }), operation: exportAlumni });
