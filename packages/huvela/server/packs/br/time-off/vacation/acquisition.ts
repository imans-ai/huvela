/**
 * The Brazilian vacation regimes as pure functions (ADR 0031): the acquisition periods of
 * `br.clt_vacation` and the recess periods of `br.intern_recess`, replayed in full from the
 * relationship's facts every time they are asked, so a corrected leave moves every later period and
 * nothing needs a hand-written repair.
 *
 * `br.clt_vacation` (CLT arts. 129 to 133):
 *
 * - Periods of twelve months from admission (or from the opening state's anchor), each followed by
 *   twelve months to grant it: the next period starts when the previous one ends, taken or not.
 * - The days of a complete period come from the band of its unjustified absences (art. 130), plus
 *   the days a Collective Agreement or a policy adds above the band; more absences than the last
 *   band give none (the period is `forfeited` for that reason and the next one starts as usual).
 * - The right is lost in the course of the period (art. 133) by paid leave of more than thirty days,
 *   a paid stoppage of more than thirty days, or accident or sickness benefit for more than six
 *   months even if discontinuous; a new period starts the day the worker returns. A loss read from a
 *   provisional segment (a benefit not yet decided) makes the period `needs_review`, never
 *   `forfeited`.
 * - The open period shows the days earned so far as `accruing`, months counted when they have more
 *   than fourteen days (art. 146, parágrafo único), never as available.
 * - A collective vacation taken with proportional days (art. 140; `collectiveRestarts`) closes the
 *   period in course the day before it, vested with its proportional days and usable from the
 *   collective's first day; the next period starts when the worker returns.
 * - Unpaid leave and other suspensions do not count towards the period, which is extended by their
 *   days (needs-validation: br.time-off.vacation-suspension-extends-period).
 *
 * `br.intern_recess` (Lei 11.788/2008, art. 13): thirty days after a year of internship,
 * proportional before, no bands, no loss and no cash-out.
 *
 * Every figure is read from the Statutory Dataset in force on the date asked; nothing here is a
 * legal constant. Not legal advice.
 */
import type { RegimeEvaluation, RegimeInput, RegimePeriod } from '../../../../areas/time-off/ports';
import type { DatasetPin } from '../../../../kernel/country/ports';
import { LocalDate } from '../../../../kernel/time';
import type { BrCltVacationRules, BrInternRecessRules } from './content';

const BASIS = 'huvela.pack.br.time_off.vacation.basis';
const REASON = 'huvela.pack.br.time_off.vacation.reasons';

type Segment = RegimeInput['segments'][number];

/** What a stretch away does to the acquisition period. */
type LossBasis = 'paid_leave' | 'paid_stoppage' | 'benefit' | 'suspension';

/** A stretch of consecutive days with the same effect on the period. */
interface Run {
  readonly basis: LossBasis;
  readonly from: LocalDate;
  readonly to: LocalDate;
  /** The first day of the run that counts towards its threshold (a sickness counts from the day after the employer-paid days). */
  readonly countsFrom: LocalDate;
  readonly provisional: boolean;
}

/** The categories whose days past the employer-paid ones are a social-security benefit. */
const BENEFIT_CATEGORIES: readonly string[] = ['sickness', 'work_accident'];

/** The categories that suspend the contract without a loss trigger of their own. */
const SUSPENSION_CATEGORIES: readonly string[] = ['unpaid', 'contract_suspension', 'disciplinary_suspension'];

/**
 * The loss basis a segment's treatment states (`lossBasis`, when the treatment port supplies it),
 * else the one its category implies. A paid leave or a paid stoppage is known only from the
 * treatment: no category implies one.
 */
function basisOf(segment: Segment): LossBasis | 'sickness' | null {
  const stated = (segment as Segment & { readonly lossBasis?: LossBasis | null }).lossBasis;
  if (stated !== undefined) return stated;
  if (BENEFIT_CATEGORIES.includes(segment.category)) return 'sickness';
  if (SUSPENSION_CATEGORIES.includes(segment.category)) return 'suspension';
  return null;
}

const next = (date: LocalDate) => LocalDate.addDays(date, 1);
const daysIn = (from: LocalDate, to: LocalDate) => LocalDate.daysBetween(from, to) + 1;

/** Merges the segments into runs of consecutive days with the same basis, in date order. */
function runsOf(segments: readonly Segment[], employerPaidDays: number): Run[] {
  const typed = segments
    .map(segment => ({ segment, basis: basisOf(segment) }))
    .filter((item): item is { segment: Segment; basis: LossBasis | 'sickness' } => item.basis !== null)
    .sort((a, b) => LocalDate.compare(a.segment.startsOn, b.segment.startsOn));
  const merged: { basis: LossBasis | 'sickness'; from: LocalDate; to: LocalDate; provisional: boolean }[] = [];
  for (const { segment, basis } of typed) {
    const last = merged.at(-1);
    if (last && last.basis === basis && LocalDate.compare(next(last.to), segment.startsOn) >= 0) {
      last.to = LocalDate.max(last.to, segment.endsOn);
      last.provisional = last.provisional || segment.provisional;
      continue;
    }
    merged.push({ basis, from: segment.startsOn, to: segment.endsOn, provisional: segment.provisional });
  }
  return merged.flatMap((run): Run[] => {
    if (run.basis !== 'sickness') return [{ basis: run.basis, from: run.from, to: run.to, countsFrom: run.from, provisional: run.provisional }];
    const countsFrom = LocalDate.addDays(run.from, employerPaidDays);
    if (LocalDate.compare(countsFrom, run.to) > 0) return [];
    return [{ basis: 'benefit', from: run.from, to: run.to, countsFrom, provisional: run.provisional }];
  });
}

/** Days of `run` counting towards its threshold inside `[from, to]`. */
function countedDays(run: Run, from: LocalDate, to: LocalDate): number {
  const start = LocalDate.max(run.countsFrom, from);
  const end = LocalDate.min(run.to, to);
  return LocalDate.compare(start, end) > 0 ? 0 : daysIn(start, end);
}

/** The end of a period of `months` from `from`, extended by the suspended days inside it. */
function periodEnd(from: LocalDate, months: number, runs: readonly Run[]): LocalDate {
  const nominal = LocalDate.addDays(LocalDate.addMonths(from, months), -1);
  let to = nominal;
  for (let step = 0; step < 12; step++) {
    const suspended = runs.filter(run => run.basis === 'suspension').reduce((sum, run) => sum + countedDays(run, from, to), 0);
    const extended = LocalDate.addDays(nominal, suspended);
    if (extended === to) break;
    to = extended;
  }
  return to;
}

interface Loss {
  readonly on: LocalDate;
  readonly basis: LossBasis;
  /** The day the worker came back, when they have: the next period starts on it. */
  readonly returnOn: LocalDate | null;
  readonly provisional: boolean;
}

// needs-validation: br.time-off.vacation-benefit-six-months
/** The first day in `[from, to]` on which a loss trigger of art. 133 is crossed, if any. */
function firstLoss(rules: BrCltVacationRules, runs: readonly Run[], from: LocalDate, to: LocalDate, asOf: LocalDate): Loss | null {
  const benefitLimit = LocalDate.daysBetween(from, LocalDate.addMonths(from, rules.loss.benefitMonths));
  const limits: Readonly<Record<Exclude<LossBasis, 'suspension'>, number>> = {
    paid_leave: rules.loss.paidLeaveDays,
    paid_stoppage: rules.loss.paidStoppageDays,
    benefit: benefitLimit,
  };
  let found: Loss | null = null;
  for (const basis of ['paid_leave', 'paid_stoppage', 'benefit'] as const) {
    let total = 0;
    for (const run of runs.filter(item => item.basis === basis)) {
      const inside = countedDays(run, from, to);
      if (inside === 0) continue;
      // Paid leave and paid stoppage count one continuous stretch; benefit days add up even if discontinuous.
      const before = basis === 'benefit' ? total : 0;
      if (before + inside > limits[basis]) {
        const on = LocalDate.addDays(LocalDate.max(run.countsFrom, from), limits[basis] - before);
        const returnOn = LocalDate.compare(run.to, asOf) < 0 ? next(run.to) : null;
        if (!found || LocalDate.compare(on, found.on) < 0) found = { on, basis, returnOn, provisional: run.provisional };
        break;
      }
      total += inside;
    }
  }
  return found;
}

// needs-validation: br.time-off.vacation-proportional-fraction
/** Months of `[from, cut]`, counted from `from`, that have more than `above` days (at most `months`). */
export function monthsCounted(from: LocalDate, cut: LocalDate, above: number, months: number): number {
  let counted = 0;
  for (let month = 1; month <= months; month++) {
    const start = LocalDate.addMonths(from, month - 1);
    if (LocalDate.compare(start, cut) > 0) break;
    const end = LocalDate.min(LocalDate.addDays(LocalDate.addMonths(from, month), -1), cut);
    if (daysIn(start, end) > above) counted++;
  }
  return counted;
}

/** `numerator / denominator` as an exact decimal string with at most four places (rounded down). */
export function decimalDays(numerator: number, denominator: number): string {
  const scaled = Math.floor((numerator * 10000) / denominator);
  const whole = Math.floor(scaled / 10000);
  const fraction = String(scaled % 10000).padStart(4, '0').replace(/0+$/, '');
  return fraction.length > 0 ? `${whole}.${fraction}` : String(whole);
}

// needs-validation: br.time-off.vacation-more-than-32
/** The days of the band a count of unjustified absences falls in; 0 past the last band (art. 130). */
export function bandDays(rules: BrCltVacationRules, unjustified: number): number {
  const rows = [...rules.bands.rows].sort((a, b) => a.maxUnjustified - b.maxUnjustified);
  return rows.find(row => unjustified <= row.maxUnjustified)?.days ?? 0;
}

const countBetween = (dates: readonly LocalDate[], from: LocalDate, to: LocalDate) =>
  dates.filter(date => LocalDate.compare(date, from) >= 0 && LocalDate.compare(date, to) <= 0).length;

const integerParameter = (input: RegimeInput, key: string) => {
  const value = input.parameters[key];
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : 0;
};

/** The Rule Parameter of the days above the band, as the regime reads it from `parameters`. */
export const EXTRA_DAYS_PARAMETER = 'time-off.vacation_extra_days';

/**
 * `br.clt_vacation`: every acquisition period of the relationship up to `asOf`, the last one
 * accruing. `pins` are the dataset versions the caller read the rules from.
 */
export function evaluateCltVacation(rules: BrCltVacationRules, input: RegimeInput, pins: readonly DatasetPin[]): RegimeEvaluation {
  const extraDays = integerParameter(input, EXTRA_DAYS_PARAMETER);
  const end = input.relationship.end;
  const lastDay = end ? LocalDate.min(input.asOf, end) : input.asOf;
  const runs = runsOf(input.segments, rules.loss.employerPaidSickDays);
  const unjustified = [...input.unjustifiedDays].sort();
  const restarts = [...(input.collectiveRestarts ?? [])].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn));
  const periods: RegimePeriod[] = [];
  let from = input.anchor?.earnFrom ?? input.relationship.start;
  let sequence = input.anchor?.sequence ?? 1;
  let review: string | null = null;

  while (LocalDate.compare(from, lastDay) <= 0) {
    const nominalTo = periodEnd(from, rules.acquisition.months, runs);
    // A collective vacation taken with proportional days closes the period the day before it (art. 140).
    const restart = restarts.find(item => LocalDate.compare(item.startsOn, from) > 0 && LocalDate.compare(item.startsOn, nominalTo) <= 0) ?? null;
    const to = restart ? LocalDate.addDays(restart.startsOn, -1) : nominalTo;
    const loss = firstLoss(rules, runs, from, LocalDate.min(to, lastDay), input.asOf);
    if (loss) {
      const reasonKey = `${REASON}.loss_${loss.basis}`;
      periods.push({
        sequence,
        earnFrom: from,
        earnTo: loss.on,
        availableFrom: loss.on,
        useBy: null,
        expiresOn: null,
        state: loss.provisional ? 'needs_review' : 'forfeited',
        entitled: '0',
        basis: { lines: [{ key: `${BASIS}.period`, params: { from, to: loss.on } }, { key: `${BASIS}.loss_${loss.basis}`, params: { on: loss.on, reference: rules.loss.reference } }] },
        reasonKey: loss.provisional ? `${REASON}.loss_provisional` : reasonKey,
      });
      if (loss.provisional) review = `${REASON}.loss_provisional`;
      if (!loss.returnOn || LocalDate.compare(loss.returnOn, lastDay) > 0) break;
      from = loss.returnOn;
      sequence++;
      continue;
    }

    const counted = countBetween(unjustified, from, LocalDate.min(to, lastDay));
    const banded = bandDays(rules, counted);
    const days = banded > 0 ? banded + extraDays : 0;
    const lines: { key: string; params: Record<string, string | number> }[] = [
      { key: `${BASIS}.period`, params: { from, to } },
      { key: `${BASIS}.band`, params: { unjustified: counted, days: banded, reference: rules.bands.reference } },
    ];
    if (banded > 0 && extraDays > 0) lines.push({ key: `${BASIS}.extra`, params: { days: extraDays } });

    if (restart) {
      // needs-validation: br.time-off.collective-new-period-start
      const avos = monthsCounted(from, to, rules.proportional.monthFractionDaysAbove, rules.acquisition.months);
      lines.push({ key: `${BASIS}.collective_restart`, params: { avos, months: rules.acquisition.months, startsOn: restart.startsOn, returnOn: restart.returnOn, reference: rules.collective.reference } });
      const entitled = decimalDays(days * avos, rules.acquisition.months);
      periods.push({
        sequence,
        earnFrom: from,
        earnTo: to,
        availableFrom: restart.startsOn,
        useBy: LocalDate.addDays(LocalDate.addMonths(restart.startsOn, rules.concession.months), -1),
        expiresOn: null,
        state: days > 0 && avos > 0 ? 'vested' : 'forfeited',
        entitled: days > 0 ? entitled : '0',
        basis: { lines },
        reasonKey: days > 0 && avos > 0 ? null : `${REASON}.band_exhausted`,
      });
      from = restart.returnOn;
      sequence++;
      continue;
    }

    const availableFrom = next(to);
    const useBy = LocalDate.addDays(LocalDate.addMonths(availableFrom, rules.concession.months), -1);
    const complete = LocalDate.compare(to, lastDay) <= 0;

    if (complete) {
      periods.push({
        sequence,
        earnFrom: from,
        earnTo: to,
        availableFrom,
        useBy,
        expiresOn: null,
        state: days > 0 ? 'vested' : 'forfeited',
        entitled: String(days),
        basis: { lines },
        reasonKey: days > 0 ? null : `${REASON}.band_exhausted`,
      });
      from = availableFrom;
      sequence++;
      continue;
    }

    const avos = monthsCounted(from, lastDay, rules.proportional.monthFractionDaysAbove, rules.acquisition.months);
    lines.push({ key: `${BASIS}.so_far`, params: { avos, months: rules.acquisition.months, reference: rules.proportional.reference } });
    periods.push({
      sequence,
      earnFrom: from,
      earnTo: to,
      availableFrom,
      useBy,
      expiresOn: null,
      state: 'accruing',
      entitled: decimalDays(days * avos, rules.acquisition.months),
      basis: { lines },
      reasonKey: null,
    });
    break;
  }

  return review === null ? { status: 'evaluated', periods, pins } : { status: 'needs_review', reasonKey: review, periods, pins };
}

/** `br.intern_recess`: the recess periods of an internship up to `asOf`. */
export function evaluateInternRecess(rules: BrInternRecessRules, input: RegimeInput, pins: readonly DatasetPin[]): RegimeEvaluation {
  const end = input.relationship.end;
  const lastDay = end ? LocalDate.min(input.asOf, end) : input.asOf;
  const periods: RegimePeriod[] = [];
  let from = input.anchor?.earnFrom ?? input.relationship.start;
  let sequence = input.anchor?.sequence ?? 1;
  while (LocalDate.compare(from, lastDay) <= 0) {
    const to = LocalDate.addDays(LocalDate.addMonths(from, rules.afterMonths), -1);
    const availableFrom = next(to);
    // The recess is taken during the internship: it can no longer be taken once the internship ends.
    const expiresOn = end ? next(end) : null;
    if (LocalDate.compare(to, lastDay) <= 0) {
      periods.push({
        sequence,
        earnFrom: from,
        earnTo: to,
        availableFrom,
        useBy: end,
        expiresOn,
        state: 'vested',
        entitled: String(rules.days),
        basis: { lines: [{ key: `${BASIS}.recess`, params: { from, to, days: rules.days, reference: rules.reference } }] },
        reasonKey: null,
      });
      from = availableFrom;
      sequence++;
      continue;
    }
    const avos = monthsCounted(from, lastDay, rules.monthFractionDaysAbove, rules.afterMonths);
    periods.push({
      sequence,
      earnFrom: from,
      earnTo: to,
      // A proportional recess may be taken before the year is complete (art. 13, §2º).
      availableFrom: rules.proportional ? from : availableFrom,
      useBy: end,
      expiresOn,
      state: 'accruing',
      entitled: decimalDays(rules.days * avos, rules.afterMonths),
      basis: { lines: [{ key: `${BASIS}.recess_so_far`, params: { avos, months: rules.afterMonths, reference: rules.reference } }] },
      reasonKey: null,
    });
    break;
  }
  return { status: 'evaluated', periods, pins };
}
