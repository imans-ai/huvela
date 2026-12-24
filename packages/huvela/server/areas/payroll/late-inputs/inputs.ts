import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { DISPOSITIONS } from './schema';

export const lateQuery = z.object({ runId: Id.schema.optional() });
export const lateDecision = z.object({
  runId: Id.schema,
  relationshipId: Id.schema,
  key: z.string().regex(/^[a-f0-9]{64}$/),
  disposition: z.enum(DISPOSITIONS),
  reason: z.string().trim().min(1).max(500),
  targetRunId: Id.schema.optional(),
  benefitDifference: z.strictObject({ snapshotId: Id.schema, amount: z.string().regex(/^-?\d{1,14}(?:\.\d{1,6})?$/) }).optional(),
});
