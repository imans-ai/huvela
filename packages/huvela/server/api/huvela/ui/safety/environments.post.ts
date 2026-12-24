import { z } from 'zod';
import { saveEnvironment } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.safety.exposure_manage',
  input: z.object({ id: Id.schema.optional(), establishmentId: Id.schema, externalPartyId: Id.schema.optional(), name: z.string().trim().min(1).max(200), description: z.string().trim().min(1).max(4000), from: LocalDate.schema, to: LocalDate.schema.nullish() }),
  operation: saveEnvironment,
});
