import { z } from 'zod';
import { printout } from '../../../../areas/issuance';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.issuance.confirm_on_behalf', input: z.object({ issuanceId: Id.schema, locale: z.string().max(30).optional() }), operation: printout });
