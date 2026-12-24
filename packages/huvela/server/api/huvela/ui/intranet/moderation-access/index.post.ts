import { z } from 'zod';
import { openModerationAccess } from '../../../../../areas/intranet';
import { defineHuvelaRoute } from '../../../../../kernel/http';
import { Id } from '../../../../../kernel/ids';
import { LocalDate } from '../../../../../kernel/time';

export default defineHuvelaRoute({
  permission: 'huvela.intranet.moderation_access',
  input: z.object({ spaceId: Id.schema, purpose: z.enum(['reported_item', 'ethics', 'legal', 'orphaned']), reason: z.string().max(1000), reference: z.string().max(240).optional(), from: LocalDate.schema.optional(), to: LocalDate.schema.optional(), caseId: Id.schema.optional(), holdId: Id.schema.optional() }),
  operation: openModerationAccess,
});
