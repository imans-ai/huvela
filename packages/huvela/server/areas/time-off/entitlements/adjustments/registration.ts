/**
 * What the balance-adjustment part registers at boot, called from the group's composition file:
 * the subject kind of an adjustment, its Request Type, and the reaction that keeps the ledger in
 * step with every absence event (`followAbsence`, idempotent, so a handler that runs twice posts
 * nothing twice). `huvela.time_off.balances_adjust` needs no registration: only a Grant reaches it.
 */
import { registerRequestType } from '../../../../kernel/approvals';
import type { CommandContext } from '../../../../kernel/http';
import { type Id, subjectKinds } from '../../../../kernel/ids';
import { type OutboxEvent, subscribe } from '../../../../kernel/outbox';
import { absenceCancelled, absenceChanged, absenceCorrected, absenceRecorded, absenceReturnRecorded } from '../../absences/events';
import { balanceAdjustmentType } from './adjustments';
import { FOLLOW_REASON, followAbsence } from './follow';
import { balanceAdjustmentKind } from './kinds';

async function follow(ctx: CommandContext, event: OutboxEvent<{ absenceId: Id }>): Promise<void> {
  await followAbsence(ctx, { absenceId: event.data.absenceId, reason: FOLLOW_REASON });
}

export function registerBalanceAdjustments(): void {
  subjectKinds.register(balanceAdjustmentKind, 'time-off');
  registerRequestType(balanceAdjustmentType);
  const subscriber = { name: 'time-off.ledgerFollowsAbsence', handle: follow };
  subscribe(absenceRecorded, subscriber);
  subscribe(absenceChanged, subscriber);
  subscribe(absenceCorrected, subscriber);
  subscribe(absenceCancelled, subscriber);
  subscribe(absenceReturnRecorded, subscriber);
}
