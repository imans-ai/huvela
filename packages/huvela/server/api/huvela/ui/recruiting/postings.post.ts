import { z } from 'zod';
import { publishPosting, savePostingDraft, unpublishPosting } from '../../../../areas/recruiting';
import { defineHuvelaRoute, defineCommand } from '../../../../kernel/http';
import { Id } from '../../../../kernel/ids';

const input = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), openingId: Id.schema, version: z.number().int().nonnegative(), audience: z.enum(['internal', 'public']), content: z.object({
    title: z.string().max(160), description: z.string().max(16000), locale: z.string().max(5), noticeVersion: z.string().max(160),
    items: z.array(z.object({ id: z.string(), type: z.literal('yes_no'), text: z.record(z.string(), z.string().max(2000)), required: z.literal(true) })).max(40).optional(),
    rules: z.array(z.object({ item: z.string(), criterionId: Id.schema, accepted: z.array(z.enum(['yes', 'no'])).max(2) })).max(40).optional(),
  }) }),
  z.object({ action: z.literal('publish'), id: Id.schema, version: z.number().int().positive(), confirmations: z.record(z.string(), z.array(z.string()).max(20)) }),
  z.object({ action: z.literal('unpublish'), id: Id.schema, version: z.number().int().positive() }),
]);

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input,
  operation: defineCommand('recruiting.postingAction', async (ctx, action: z.infer<typeof input>) => {
    const options = { expectedVersion: action.version };
    switch (action.action) {
      case 'save': return savePostingDraft(ctx, action, options);
      case 'publish': return publishPosting(ctx, action, options);
      case 'unpublish': return unpublishPosting(ctx, action, options);
    }
  }),
});
