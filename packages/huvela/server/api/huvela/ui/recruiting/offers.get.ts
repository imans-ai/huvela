import { z } from 'zod';
import { offers } from '../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.offers_manage', input: z.object({ candidacyId: Id.schema.optional() }), operation: offers });
