import { z } from 'zod';
import { openAction, safetyActionOrigins, safetyCorrection } from '../../../../areas/safety';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.safety.actions_manage', operation: openAction, input: safetyCorrection.extend({
  establishmentId: Id.schema, origin: z.strictObject({ kind: z.enum(safetyActionOrigins), ref: Id.schema }),
}) });
