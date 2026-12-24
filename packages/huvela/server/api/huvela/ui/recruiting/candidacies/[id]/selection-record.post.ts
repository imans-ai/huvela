import { z } from 'zod';
import { recordAccommodation, recordCorrection, recordEligibilityDeclaration, recordReconsideration } from '../../../../../../areas/recruiting';
import { defineHuvelaRoute, defineCommand } from '../../../../../../kernel/http';
import { Id } from '../../../../../../kernel/ids';
import { Instant } from '../../../../../../kernel/time';

const id = Id.schema;
const means = z.string().trim().min(1).max(80);
const text = z.string().trim().min(1).max(1000);
const input = z.discriminatedUnion('kind', [
  z.object({ id, kind: z.literal('declaration'), targetGroup: z.string().max(64), declared: z.boolean(), means }),
  z.object({ id, kind: z.literal('correction'), description: text, means, submissionId: id.optional(), flag: z.object({ id, answer: z.string().max(150) }).optional() }),
  z.object({ id, kind: z.literal('accommodation'), options: z.array(z.enum(['interpreter', 'accessible_venue', 'extra_time', 'accessible_material'])).max(4) }),
  z.object({ id, kind: z.literal('reconsideration'), requestedAt: Instant.schema, means, grounds: text, outcome: z.enum(['upheld', 'reopened']), rationale: text, requestId: id.optional() }),
]);

const operation = defineCommand('recruiting.recordSelection', async (ctx, body: z.output<typeof input>) => {
  switch (body.kind) {
    case 'declaration': return recordEligibilityDeclaration(ctx, body);
    case 'accommodation': return recordAccommodation(ctx, body);
    case 'correction': return recordCorrection(ctx, body);
    case 'reconsideration': return recordReconsideration(ctx, body);
  }
});

export default defineHuvelaRoute({ permission: 'huvela.recruiting.manage', input, operation });
