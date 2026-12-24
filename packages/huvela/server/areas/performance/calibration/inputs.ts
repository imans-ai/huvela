import { z } from 'zod';
import type { CommandOptions, Context } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { concludeSession, confirmUnchanged, openSession, recordDecision, saveSession, saveSessionNotes, sendBack, waiveCalibration } from './sessions';

const text = z.string().trim().min(1).max(5000);
const session = z.object({ sessionId: Id.schema });
const review = session.extend({ reviewId: Id.schema });
export const update = z.discriminatedUnion('action', [
  z.object({ action: z.literal('save'), id: Id.schema.optional(), cycleId: Id.schema, name: text, facilitator: Id.schema.optional(), reviewIds: z.array(Id.schema).min(1).max(500), participants: z.array(Id.schema).max(500).optional(), guideline: z.record(z.string(), z.number()).optional() }),
  session.extend({ action: z.literal('open') }),
  session.extend({ action: z.literal('conclude') }),
  session.extend({ action: z.literal('notes'), notes: text.nullable() }),
  review.extend({ action: z.literal('decision'), field: z.enum(['overall', 'potential']), newValue: z.string().max(40), proposedBy: Id.schema, justification: text }),
  review.extend({ action: z.literal('confirm') }),
  review.extend({ action: z.literal('sendBack'), reason: text }),
  z.object({ action: z.literal('waive'), reviewId: Id.schema, reason: text }),
]);

/** Dispatch without introducing a second transaction or consuming the caller's If-Match. */
export const updateCalibration = Object.assign(async (ctx: Context, input: z.output<typeof update>, options?: CommandOptions) => {
  switch (input.action) {
    case 'save': return saveSession(ctx, input, options);
    case 'open': return openSession(ctx, input, options);
    case 'conclude': return concludeSession(ctx, input, options);
    case 'notes': return saveSessionNotes(ctx, input, options);
    case 'decision': return recordDecision(ctx, input, options);
    case 'confirm': return confirmUnchanged(ctx, input, options);
    case 'sendBack': return sendBack(ctx, input, options);
    case 'waive': return waiveCalibration(ctx, input, options);
  }
}, { kind: 'command' as const, operation: 'performance.updateCalibration' });
