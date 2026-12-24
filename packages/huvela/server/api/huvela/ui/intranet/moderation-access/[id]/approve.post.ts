import { z } from 'zod';
import { approveModerationAccess, spacesInputs } from '../../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../../kernel/http';

export default defineHuvelaRoute({ permission: 'huvela.intranet.moderation_access', input: spacesInputs.spaceQuery.extend({ exportApproval: z.boolean().optional() }), operation: approveModerationAccess });
