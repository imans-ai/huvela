import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { appendRecovery } from '../journal/append';

/** Continue above the last known number; the unavailable range is an immutable journal event. */
export const recoverSequence = defineCommand('timeclock.recoverSequence', async (ctx, input: { recorderId: Id; reason: string }) => {
  if (!ctx.can('huvela.timeclock.manage')) throw new HuvelaError('no_permission');
  const reason = input.reason.trim();
  if (!reason || reason.length > 500) throw new HuvelaError('invalid_input', { details: { rule: 'recovery_reason_required' } });
  const recovery = await appendRecovery(ctx, { recorderId: input.recorderId, reason });
  await recordAuditEvent(ctx, { action: 'timeclock.sequence.recovered', subject: { kind: 'timeclock_recorder', id: input.recorderId }, reason });
  return recovery;
});
