/** The shapes the `handoff` group's routes accept. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { DISPATCH_CHANNELS } from './schema';

export const dispatchInput = z.object({
  runId: Id.schema,
  channel: z.enum(DISPATCH_CHANNELS),
  recipient: z.string().trim().min(1).max(160),
  at: z.string().datetime({ offset: true }).nullish(),
  note: z.string().max(1000).nullish(),
  onBehalfOf: z.string().max(160).nullish(),
});

export const refusalInput = z.object({ runId: Id.schema, reason: z.string().trim().min(5).max(2000), onBehalfOf: z.string().max(160).nullish() });

export const packageRef = z.object({ packageId: Id.schema });
