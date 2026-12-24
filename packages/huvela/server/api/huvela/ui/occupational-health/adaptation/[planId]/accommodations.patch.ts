import { z } from 'zod';
import { saveAccommodation } from '../../../../../../areas/occupational-health';
import { defineHuvelaRoute } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';
import { LocalDate } from '../../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.occupational_health.adaptation_manage',
  input: z.object({ planId: Id.schema, accommodationId: Id.schema,
    type: z.enum(['task', 'equipment', 'schedule', 'place', 'temporary_reassignment']),
    state: z.enum(['proposed', 'agreed', 'in_place', 'ineffective', 'declined', 'ended']),
    ownerPersonId: Id.schema, dueOn: LocalDate.schema, checkOn: LocalDate.schema.optional(),
    evidenceId: Id.schema.optional(), movementId: Id.schema.optional(),
  }),
  operation: saveAccommodation,
});
