import { z } from 'zod';
import { alumni } from '../../../../../areas/journeys';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.alumni.manage', input: z.object({ legalEntityId: Id.schema.optional(), interest: z.enum(['news', 'openings', 'rehire_contact']).optional() }), operation: alumni });
