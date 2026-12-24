/**
 * The Brazilian reading of vacation at a termination: each lot classified as `vested_unused`,
 * `overdue` (its concession deadline passed before the legal end: the remaining days are all late),
 * `proportional` (the open period, by months with more than fourteen days up to the legal end, art.
 * 146 parágrafo único and art. 147), `forfeited` or `unknown`. Days only: the amounts, the third
 * and the double are payroll's. Dismissal for cause keeps the vested lots and drops the
 * proportional one (art. 146, parágrafo único).
 *
 * The windows a lot's risk is measured against, the January election of the 13th-salary advance
 * (Lei 4.749/1965, art. 2º, §2º) and the checks of an opening-state row are here too.
 *
 * Every figure is read from the dataset; not legal advice.
 */
import type {
  OpeningRow, SettledLot, SettlementInput, SettlementReading, ThirteenthAdvanceWindow, VacationWindows,
} from '../../../../areas/time-off/ports';
import type { DatasetPin } from '../../../../kernel/country/ports';
import { LocalDate } from '../../../../kernel/time';
import { bandDays, decimalDays, monthsCounted } from './acquisition';
import type { BrCltVacationRules, BrInternRecessRules } from './content';

const BASIS = 'huvela.pack.br.time_off.vacation.settlement';

const remainingOf = (lot: SettlementInput['lots'][number]) => Math.max(lot.entitledDays - lot.takenDays - lot.soldDays, 0);

/** `br.clt_vacation` at a termination. */
export function settleCltVacation(rules: BrCltVacationRules, input: SettlementInput, pins: readonly DatasetPin[]): SettlementReading {
  const lots = input.lots.map((lot): SettledLot => {
    const base = { key: lot.key, sequence: lot.sequence, earnFrom: lot.earnFrom, earnTo: lot.earnTo, soldDays: lot.soldDays };
    if (lot.state === 'needs_review' || !input.openingComplete) {
      return { ...base, kind: 'unknown', days: '0', lateDays: '0', avos: null, basis: [{ key: `${BASIS}.unknown` }] };
    }
    if (lot.state === 'forfeited' || lot.state === 'expired' || lot.state === 'closed') {
      return { ...base, kind: 'forfeited', days: '0', lateDays: '0', avos: null, basis: [{ key: `${BASIS}.forfeited`, params: { state: lot.state } }] };
    }
    if (lot.state === 'vested') {
      const remaining = remainingOf(lot);
      const overdue = lot.useBy !== null && LocalDate.compare(lot.useBy, input.legalEnd) < 0;
      return {
        ...base,
        kind: overdue ? 'overdue' : 'vested_unused',
        days: String(remaining),
        lateDays: overdue ? String(remaining) : '0',
        avos: null,
        basis: [{ key: overdue ? `${BASIS}.overdue` : `${BASIS}.vested`, params: { entitled: lot.entitledDays, taken: lot.takenDays, sold: lot.soldDays, reference: overdue ? rules.lateConcession.reference : rules.concession.reference } }],
      };
    }
    // The open period: proportional, unless the reason class drops it.
    if (input.reasonClass === 'for_cause' && !rules.forCause.keepsProportional) {
      return { ...base, kind: 'forfeited', days: '0', lateDays: '0', avos: null, basis: [{ key: `${BASIS}.for_cause`, params: { reference: rules.forCause.reference } }] };
    }
    const cut = LocalDate.min(input.legalEnd, lot.earnTo);
    const avos = monthsCounted(lot.earnFrom, cut, rules.proportional.monthFractionDaysAbove, rules.acquisition.months);
    const banded = bandDays(rules, lot.unjustifiedDays);
    const owed = Math.max(banded * avos - (lot.takenDays + lot.soldDays) * rules.acquisition.months, 0);
    return {
      ...base,
      kind: 'proportional',
      days: decimalDays(owed, rules.acquisition.months),
      lateDays: '0',
      avos,
      basis: [{ key: `${BASIS}.proportional`, params: { avos, months: rules.acquisition.months, band: banded, unjustified: lot.unjustifiedDays, reference: rules.proportional.reference } }],
    };
  });
  return { status: 'settled', lots, pins };
}

/** `br.intern_recess` at the end of an internship: the recess not taken, proportional for the open year. */
export function settleInternRecess(rules: BrInternRecessRules, input: SettlementInput, pins: readonly DatasetPin[]): SettlementReading {
  const lots = input.lots.map((lot): SettledLot => {
    const base = { key: lot.key, sequence: lot.sequence, earnFrom: lot.earnFrom, earnTo: lot.earnTo, soldDays: 0 };
    if (lot.state === 'needs_review') return { ...base, kind: 'unknown', days: '0', lateDays: '0', avos: null, basis: [{ key: `${BASIS}.unknown` }] };
    if (lot.state === 'vested') {
      return { ...base, kind: 'vested_unused', days: String(remainingOf(lot)), lateDays: '0', avos: null, basis: [{ key: `${BASIS}.recess`, params: { reference: rules.reference } }] };
    }
    if (lot.state !== 'accruing') return { ...base, kind: 'forfeited', days: '0', lateDays: '0', avos: null, basis: [{ key: `${BASIS}.forfeited`, params: { state: lot.state } }] };
    const avos = monthsCounted(lot.earnFrom, LocalDate.min(input.legalEnd, lot.earnTo), rules.monthFractionDaysAbove, rules.afterMonths);
    const owed = Math.max(rules.days * avos - lot.takenDays * rules.afterMonths, 0);
    return {
      ...base,
      kind: 'proportional',
      days: decimalDays(owed, rules.afterMonths),
      lateDays: '0',
      avos,
      basis: [{ key: `${BASIS}.recess_proportional`, params: { avos, months: rules.afterMonths, reference: rules.reference } }],
    };
  });
  return { status: 'settled', lots, pins };
}

/** The dates a CLT lot is measured against: the cash-out request deadline, the notice and the payment lead. */
export function cltWindows(rules: BrCltVacationRules, earnTo: LocalDate, entitledDays: number, pins: readonly DatasetPin[]): VacationWindows {
  return {
    cashOutRequestBy: LocalDate.addDays(earnTo, -rules.cashOut.requestDaysBeforeEnd),
    cashOutMaxDays: Math.floor((entitledDays * rules.cashOut.numerator) / rules.cashOut.denominator),
    noticeDays: rules.notice.days,
    paymentDaysBefore: rules.payment.daysBefore,
    pins,
  };
}

/** The recess has no cash-out, no statutory notice and no payment lead. */
export function recessWindows(pins: readonly DatasetPin[]): VacationWindows {
  return { cashOutRequestBy: null, cashOutMaxDays: 0, noticeDays: 0, paymentDaysBefore: 0, pins };
}

// needs-validation: br.time-off.vacation-thirteenth-advance
/** The month of a year in which the 13th-salary advance with vacation may be asked for. */
export function thirteenthAdvanceWindow(rules: BrCltVacationRules, year: number, on: LocalDate, pins: readonly DatasetPin[]): ThirteenthAdvanceWindow {
  const from = LocalDate.of(year, rules.thirteenthAdvance.electionMonth, 1);
  const to = LocalDate.endOfMonth(from);
  const open = LocalDate.compare(from, on) <= 0 && LocalDate.compare(on, to) <= 0;
  return { open, from, to, reference: rules.thirteenthAdvance.reference, pins };
}

const OPENING = 'huvela.pack.br.time_off.vacation.opening';

/** The checks of one opening-state row of the CLT regime or the recess. */
export function checkOpeningRow(rules: BrCltVacationRules, row: OpeningRow, recess: boolean): { column: string | null; code: string; params?: Record<string, string | number> }[] {
  const issues: { column: string | null; code: string; params?: Record<string, string | number> }[] = [];
  if (!Number.isInteger(row.sequence) || row.sequence < 1) issues.push({ column: 'sequence', code: `${OPENING}.sequence` });
  if (LocalDate.compare(row.earnFrom, row.relationshipStart) < 0) issues.push({ column: 'earn_from', code: `${OPENING}.before_start` });
  if (LocalDate.compare(row.earnFrom, row.cutoverDate) > 0) issues.push({ column: 'earn_from', code: `${OPENING}.after_cutover` });
  const maxDays = rules.bands.rows.reduce((max, band) => Math.max(max, band.days), 0);
  if (row.daysTaken < 0 || row.daysTaken + row.daysSold > maxDays) issues.push({ column: 'days_taken', code: `${OPENING}.days_taken`, params: { max: maxDays } });
  const maxSold = Math.floor((maxDays * rules.cashOut.numerator) / rules.cashOut.denominator);
  if (row.daysSold < 0 || row.daysSold > (recess ? 0 : maxSold)) issues.push({ column: 'days_sold', code: `${OPENING}.days_sold`, params: { max: recess ? 0 : maxSold } });
  if (row.unjustifiedAbsences < 0) issues.push({ column: 'unjustified_absences', code: `${OPENING}.unjustified` });
  return issues;
}
