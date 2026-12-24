import { z } from 'zod';
import { offerChoices } from '../../../../../areas/recruiting';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.recruiting.offers_manage', input: z.object({}), operation: offerChoices });
