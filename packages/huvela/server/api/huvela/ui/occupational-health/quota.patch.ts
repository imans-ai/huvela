import { z } from 'zod';
import { verifyQuotaTranscription } from '../../../../areas/people';
import { defineHuvelaRoute } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

export default defineHuvelaRoute({ permission: 'huvela.occupational_health.quota_assess', input: z.object({ id: Id.schema }), operation: verifyQuotaTranscription });
