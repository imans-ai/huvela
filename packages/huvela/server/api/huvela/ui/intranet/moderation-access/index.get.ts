import { z } from 'zod';
import { moderationAccessCases } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.moderation_access', input: z.object({}), operation: moderationAccessCases });
