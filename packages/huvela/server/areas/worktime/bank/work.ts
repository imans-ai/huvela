/**
 * Due work of the `bank` group: `worktime.lotExpiring` warns the worker on the plan's warning days
 * before a lot expires, if it still has a remainder then. It never posts anything: the payout
 * happens at the closing of the sheet that contains the expiry date (ADR 0043, one posting path).
 */
import { z } from 'zod';
import type { CommandContext } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { emit } from '../../../kernel/notifications';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { getLegalEntity } from '../../../kernel/structure';
import { LocalDate, today } from '../../../kernel/time';
import { hourBankLotKind } from './kinds';
import { lotExpiringType } from './notices';
import { type LotRow, loadLedger, positionOf } from './store';

export const lotExpiringWork = defineWorkKind('worktime.lotExpiring', z.object({
  lotId: Id.schema,
  relationshipId: Id.schema,
  personId: Id.schema,
}));

/** Schedules the warnings of a new lot, one per warning day still ahead. */
export async function scheduleExpiryWarnings(ctx: CommandContext, lot: LotRow, warningDays: readonly number[]): Promise<void> {
  const zone = (await getLegalEntity(ctx, { id: lot.legalEntityId })).timeZone;
  for (const days of warningDays) {
    const date = LocalDate.addDays(lot.expiresOn, -days);
    if (date < lot.earnedOn) continue;
    await schedule(ctx, lotExpiringWork, {
      subject: { kind: hourBankLotKind, id: lot.id },
      key: `${lot.id}:${days}`,
      due: { date, timeZone: zone },
      payload: { lotId: lot.id, relationshipId: lot.relationshipId, personId: lot.personId },
    });
  }
}

/** The handler: tells the worker how much of the lot is left and when it expires. */
export async function warnLotExpiring(ctx: CommandContext, work: { readonly key: string; readonly payload: { lotId: Id; relationshipId: Id; personId: Id } }): Promise<void> {
  const ledger = await loadLedger(ctx, work.payload.relationshipId);
  const lot = ledger.lots.find(row => row.id === work.payload.lotId);
  if (!lot) return;
  const zone = (await getLegalEntity(ctx, { id: lot.legalEntityId })).timeZone;
  const on = today(ctx.clock, zone);
  if (on > lot.expiresOn) return;
  const left = positionOf(ledger, on).lots.find(row => row.id === lot.id)?.remainingSeconds ?? 0;
  if (left <= 0) return;
  await emit(ctx, {
    type: lotExpiringType,
    recipients: [{ personId: work.payload.personId }],
    subject: { kind: hourBankLotKind, id: lot.id, personId: lot.personId, relationshipId: lot.relationshipId, legalEntityId: lot.legalEntityId },
    params: { expiresOn: lot.expiresOn, minutes: Math.floor(left / 60) },
    key: `worktime.lot_expiring:${work.key}`,
  });
}
