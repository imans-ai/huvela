import { expect, it } from 'vitest';
import { allocate, credit, expiryOf, postableDebit } from '../../../server/areas/worktime/bank/domain/ledger';
import { LocalDate } from '../../../server/kernel/time';
import { BANK_CASES } from '../../../server/packs/br/worktime/cases/hour-bank-cases';

for (const example of BANK_CASES) {
  it(`${example.id}: ${example.cites}${example.pendingValidation ? ' (specialist validation pending)' : ''}`, () => {
    const lots: { id: string; earnedOn: LocalDate; expiresOn: LocalDate; creditedSeconds: number; remainingSeconds: number; expired: boolean; premiumRate: string | null }[] = [];
    const payouts: { kind: string; seconds: number; premiumRate: string | null }[] = [];
    let debt = 0;
    let shortfall = 0;
    for (const move of example.movements) {
      const on = LocalDate.parse(move.on);
      if (move.kind === 'credit') {
        const { credited } = credit({ workedSeconds: move.seconds!, factor: example.plan.creditFactor, dailyCreditMaxSeconds: example.plan.dailyCreditMaxSeconds, alreadyCreditedToday: 0 });
        const repay = Math.min(debt, credited);
        debt -= repay;
        const end = example.plan.modality === 'same_period' ? LocalDate.parse(example.movements.at(-1)!.on) : null;
        lots.push({ id: move.on, earnedOn: on, expiresOn: expiryOf(on, Math.min(example.plan.windowMonths, example.resolvedWindowMonths), end), creditedSeconds: credited, remainingSeconds: credited - repay, expired: false, premiumRate: move.premiumRate ?? null });
      }
      else if (move.kind === 'debit') {
        const balance = lots.filter(lot => lot.expiresOn >= on).reduce((sum, lot) => sum + lot.remainingSeconds, -debt);
        const debit = postableDebit({ balanceSeconds: balance, debitSeconds: move.seconds!, negativeMaxSeconds: example.plan.negativeMaxSeconds });
        const consumed = allocate(lots, debit.posted, on);
        for (const item of consumed.allocations) lots.find(lot => lot.id === item.lotId)!.remainingSeconds -= item.seconds;
        debt += consumed.uncovered;
        shortfall += debit.shortfall;
      }
      else {
        for (const lot of lots) {
          if (!lot.remainingSeconds || (!move.final && lot.expiresOn > on)) continue;
          payouts.push({ kind: lot.expiresOn <= on ? 'hour_bank_payout' : 'hour_bank_settlement', seconds: lot.remainingSeconds, premiumRate: lot.premiumRate });
          lot.remainingSeconds = 0;
        }
        if (move.final && example.plan.negativeAtTermination === 'forgive') debt = 0;
      }
    }
    expect(lots.map(({ earnedOn, expiresOn, remainingSeconds }) => ({ earnedOn, expiresOn, remainingSeconds }))).toEqual(example.expect.lots);
    expect(lots.reduce((sum, lot) => sum + lot.remainingSeconds, -debt) || 0).toBe(example.expect.balanceSeconds);
    expect(payouts).toEqual(example.expect.payouts);
    expect(shortfall).toBe(example.expect.shortfallSeconds ?? 0);
  });
}
