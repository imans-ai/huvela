/**
 * What operation group `results` registers at boot, called from its composition file: its
 * notification types, the due work of the share-date check, and its reaction to a Round's Release
 * (`climate.round.released.v1`): the Drop Signals are computed and delivered to the Round's owners,
 * and the share-date check is scheduled. The reaction is idempotent.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { subscribe } from '../../../kernel/outbox';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { roundReleased } from '../rounds/kinds';
import { findRound } from '../rounds/rounds';
import { dropSignalTeamType, dropSignalType, resultsSharedType, shareDateCheckWork, shareDateMissedType } from './kinds';
import { onShareDateDue, scheduleShareDateCheck, sharingOf } from './sharing';
import { deliverSignals, recordDropSignals } from './signals';

/** What a Release starts: its Drop Signals, told to whoever its stage lets read them, and the share-date check. */
export async function onRoundReleased(ctx: CommandContext, roundId: Id): Promise<void> {
  const round = await findRound(ctx, roundId, { lock: true }).catch(() => null);
  if (!round || round.state !== 'released') return;
  await recordDropSignals(ctx, round.id);
  await deliverSignals(ctx, round, (await sharingOf(ctx, round)).stage);
  await scheduleShareDateCheck(ctx, round);
}

export function registerResults(): void {
  for (const type of [dropSignalType, dropSignalTeamType, resultsSharedType, shareDateMissedType]) registerNotificationType(type);
  registerWorkHandler(shareDateCheckWork, async (ctx, work) => onShareDateDue(ctx, work.payload.roundId));
  subscribe(roundReleased, {
    name: 'climate.resultsOnRelease',
    handle: async (ctx, event) => {
      if (event.data.outcome === 'released') await onRoundReleased(ctx, event.data.roundId);
    },
  });
}
