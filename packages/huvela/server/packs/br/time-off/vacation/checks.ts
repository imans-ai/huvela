/**
 * The review of a vacation programming (ADR 0034): every statutory check of the Brazilian regimes
 * at the one level this file fixes for it. There is no Organization switch that changes a level;
 * retuning one is a change here, with its golden case.
 *
 * | Check | Level |
 * | --- | --- |
 * | More than three periods; a period under the minima (one of at least 14 days, the others 5) | `error` |
 * | Days beyond the lot's free days; selling more than a third; an unvested lot | `error` |
 * | Start in the two days before a holiday or the weekly rest day | `error`; `needs_review` while the rest day is only assumed |
 * | Student under 18 outside school holidays | `error` when HR recorded the school calendar; `needs_review` otherwise |
 * | Vacation inside a worked notice period | `error` |
 * | Notice shorter than the notice days | `exception` (and the worker's Acceptance) |
 * | Days after the lot's concession deadline | `exception`; the days after it are counted as late |
 * | Selling days asked after the deadline (15 days before the end of the acquisition period) | `exception` |
 * | A split, selling days, short notice | confirmed only by the worker's Acceptance (`acceptances`) |
 * | The lot is unknown or waits for review | `needs_review` |
 *
 * A reduced entitlement that cannot contain the minima is taken in one period. The payment lead
 * (two days before the start) is returned as each period's pay-by date; missing it is a warning of
 * the payment Formality later, never a check here (ADR 0034: no double for a late payment).
 *
 * Every figure comes from the dataset; nothing here is legal advice.
 */
import type {
  CheckLevel, ProgrammingCheckInput, ProgrammingIssue, ProgrammingReview, ReviewedPeriod, WorkerChoice,
} from '../../../../areas/time-off/ports';
import type { DatasetPin } from '../../../../kernel/country/ports';
import { LocalDate } from '../../../../kernel/time';
import type { BrCltVacationRules, BrInternRecessRules } from './content';

type Period = ProgrammingCheckInput['periods'][number];

const daysIn = (period: Period) => LocalDate.daysBetween(period.startsOn, period.endsOn) + 1;

const overlaps = (a: Period, b: Period) => LocalDate.compare(a.startsOn, b.endsOn) <= 0 && LocalDate.compare(b.startsOn, a.endsOn) <= 0;

const within = (period: Period, range: { readonly from: LocalDate; readonly to: LocalDate }) =>
  LocalDate.compare(range.from, period.startsOn) <= 0 && LocalDate.compare(period.endsOn, range.to) <= 0;

/** Collects issues in the order the checks run. */
class Findings {
  readonly issues: ProgrammingIssue[] = [];

  add(code: string, level: CheckLevel, reference: string, extra: { periodIndex?: number | null; params?: Record<string, string | number>; missingFact?: string } = {}): void {
    this.issues.push({
      code,
      level,
      periodIndex: extra.periodIndex ?? null,
      params: extra.params ?? {},
      reference,
      ...(extra.missingFact ? { missingFact: extra.missingFact } : {}),
    });
  }
}

/** The checks both regimes share: the lot, the dates, overlaps, the balance and the worked notice. */
function commonChecks(findings: Findings, input: ProgrammingCheckInput, reference: { lot: string; notice: string }): void {
  const { lot } = input;
  if (lot === null) {
    findings.add('lot_unknown', 'needs_review', reference.lot, { missingFact: 'opening_state' });
  }
  else if (lot.state === 'needs_review') {
    findings.add('lot_needs_review', 'needs_review', reference.lot, { missingFact: 'lot' });
  }
  else if (lot.state === 'forfeited' || lot.state === 'expired' || lot.state === 'closed') {
    findings.add('lot_not_usable', 'error', reference.lot, { params: { sequence: lot.sequence } });
  }

  input.periods.forEach((period, index) => {
    if (LocalDate.compare(period.endsOn, period.startsOn) < 0) findings.add('period_dates', 'error', reference.lot, { periodIndex: index });
    if (lot && LocalDate.compare(period.startsOn, lot.availableFrom) < 0) {
      findings.add('lot_not_vested', 'error', reference.lot, { periodIndex: index, params: { availableFrom: lot.availableFrom } });
    }
    const others = [...input.periods.filter((_, other) => other !== index), ...input.otherPeriods];
    if (others.some(other => overlaps(period, other))) findings.add('periods_overlap', 'error', reference.lot, { periodIndex: index });
    if (input.workedNotice && overlaps(period, { startsOn: input.workedNotice.from, endsOn: input.workedNotice.to })) {
      findings.add('inside_worked_notice', 'error', reference.notice, { periodIndex: index, params: { from: input.workedNotice.from, to: input.workedNotice.to } });
    }
  });

  const requested = input.periods.reduce((sum, period) => sum + Math.max(daysIn(period), 0), 0) + input.soldDays;
  if (lot && requested > lot.freeDays) findings.add('exceeds_balance', 'error', reference.lot, { params: { requested, free: lot.freeDays } });
}

// needs-validation: br.time-off.vacation-check-levels
/** `br.clt_vacation`: the CLT checks. */
export function reviewCltProgramming(rules: BrCltVacationRules, input: ProgrammingCheckInput, pins: readonly DatasetPin[]): ProgrammingReview {
  const findings = new Findings();
  const { lot } = input;
  commonChecks(findings, input, { lot: rules.acquisition.reference, notice: rules.notice.reference });

  // Splitting (art. 134, §1º).
  const all = [...input.otherPeriods, ...input.periods];
  const soldTotal = input.soldAlready + input.soldDays;
  const entitledAfterSale = (lot?.entitledDays ?? 0) - soldTotal;
  const placedNow = input.periods.reduce((sum, period) => sum + Math.max(daysIn(period), 0), 0);
  const remaining = lot ? lot.freeDays - placedNow - input.soldDays : 0;
  if (all.length > rules.split.maxPeriods) {
    findings.add('too_many_periods', 'error', rules.split.reference, { params: { max: rules.split.maxPeriods, count: all.length } });
  }
  const splitting = all.length > 1 || (remaining > 0 && input.periods.length > 0);
  if (splitting && lot) {
    if (entitledAfterSale < rules.split.minLongest + rules.split.minOthers) {
      findings.add('split_not_possible', 'error', rules.split.reference, { params: { days: entitledAfterSale, minLongest: rules.split.minLongest, minOthers: rules.split.minOthers } });
    }
    else {
      input.periods.forEach((period, index) => {
        if (daysIn(period) < rules.split.minOthers) findings.add('period_too_short', 'error', rules.split.reference, { periodIndex: index, params: { min: rules.split.minOthers } });
      });
      const hasLong = all.some(period => daysIn(period) >= rules.split.minLongest);
      if (!hasLong && remaining < rules.split.minLongest) {
        findings.add('no_long_period', 'error', rules.split.reference, { params: { min: rules.split.minLongest } });
      }
      if (remaining > 0 && remaining < rules.split.minOthers) {
        findings.add('remainder_too_short', 'error', rules.split.reference, { params: { remaining, min: rules.split.minOthers } });
      }
      if (remaining > 0 && all.length >= rules.split.maxPeriods) {
        findings.add('remainder_unplaceable', 'error', rules.split.reference, { params: { remaining, max: rules.split.maxPeriods } });
      }
    }
  }

  // needs-validation: br.time-off.vacation-cash-out
  // Selling days (art. 143).
  const maxSold = lot ? Math.floor((lot.entitledDays * rules.cashOut.numerator) / rules.cashOut.denominator) : 0;
  const requestBy = lot ? LocalDate.addDays(lot.earnTo, -rules.cashOut.requestDaysBeforeEnd) : null;
  if (input.soldDays > 0) {
    if (soldTotal > maxSold) findings.add('cash_out_over_limit', 'error', rules.cashOut.reference, { params: { max: maxSold, requested: soldTotal } });
    const askedOn = input.soldRequestedOn ?? input.decidedOn;
    if (requestBy && LocalDate.compare(askedOn, requestBy) > 0) {
      findings.add('cash_out_late', 'exception', rules.cashOut.reference, { params: { requestBy, askedOn } });
    }
  }

  // Start days (art. 134, §3º).
  const restricted = Math.max(input.parameters.startRestrictedDays, rules.startRestriction.daysBefore);
  input.periods.forEach((period, index) => {
    const ahead = (input.daysAhead[index] ?? []).slice(0, restricted);
    const holiday = ahead.find(day => day.holiday);
    const rest = ahead.find(day => day.restDay === 'yes');
    const unknown = ahead.find(day => day.restDay === 'unknown');
    if (holiday) findings.add('start_before_holiday', 'error', rules.startRestriction.reference, { periodIndex: index, params: { date: holiday.date } });
    else if (rest) findings.add('start_before_rest_day', 'error', rules.startRestriction.reference, { periodIndex: index, params: { date: rest.date } });
    else if (unknown) {
      findings.add('start_rest_day_unknown', 'needs_review', rules.startRestriction.reference, { periodIndex: index, params: { date: unknown.date }, missingFact: 'rest_day' });
    }
    else if (ahead.length < restricted) {
      findings.add('start_rest_day_unknown', 'needs_review', rules.startRestriction.reference, { periodIndex: index, missingFact: 'rest_day' });
    }
  });

  // A student under 18 (art. 136, §2º).
  if (input.student?.underAge) {
    const holidays = input.student.schoolHolidays;
    if (holidays === null) {
      findings.add('student_school_calendar', 'needs_review', rules.student.reference, { missingFact: 'school_calendar' });
    }
    else {
      input.periods.forEach((period, index) => {
        if (!holidays.some(range => within(period, range))) findings.add('student_outside_school_holidays', 'error', rules.student.reference, { periodIndex: index });
      });
    }
  }

  // Notice (art. 135).
  const noticeDays = Math.max(input.parameters.noticeDays, rules.notice.days);
  const first = [...input.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn))[0];
  const latestOn = first ? LocalDate.addDays(first.startsOn, -noticeDays) : input.decidedOn;
  const shortNotice = first !== undefined && LocalDate.compare(input.noticeOn, latestOn) > 0;
  if (shortNotice && first) {
    findings.add('short_notice', 'exception', rules.notice.reference, { params: { required: noticeDays, given: LocalDate.daysBetween(input.noticeOn, first.startsOn) } });
  }

  // needs-validation: br.time-off.vacation-late-days
  // The concession deadline (arts. 134 and 137).
  const periods: ReviewedPeriod[] = input.periods.map((period, index) => {
    let lateDays = 0;
    if (lot?.useBy && LocalDate.compare(period.endsOn, lot.useBy) > 0) {
      const lateFrom = LocalDate.max(period.startsOn, LocalDate.addDays(lot.useBy, 1));
      lateDays = LocalDate.daysBetween(lateFrom, period.endsOn) + 1;
      findings.add('after_concession_deadline', 'exception', rules.lateConcession.reference, { periodIndex: index, params: { useBy: lot.useBy, lateDays } });
    }
    return {
      startsOn: period.startsOn,
      endsOn: period.endsOn,
      days: daysIn(period),
      lateDays,
      payBy: LocalDate.addDays(period.startsOn, -rules.payment.daysBefore),
    };
  });

  const acceptances: WorkerChoice[] = [];
  if (all.length > 1 || (remaining > 0 && input.periods.length > 0)) acceptances.push('split');
  if (input.soldDays > 0) acceptances.push('cash_out');
  if (shortNotice) acceptances.push('short_notice');

  return {
    status: 'reviewed',
    issues: findings.issues,
    acceptances,
    periods,
    notice: { days: noticeDays, latestOn },
    cashOut: { maxDays: Math.max(maxSold - input.soldAlready, 0), requestBy },
    pins,
  };
}

/** `br.intern_recess`: the balance and the dates only; no cash-out, no notice, no split rule. */
export function reviewInternRecess(rules: BrInternRecessRules, input: ProgrammingCheckInput, pins: readonly DatasetPin[]): ProgrammingReview {
  const findings = new Findings();
  commonChecks(findings, input, { lot: rules.reference, notice: rules.reference });
  if (input.soldDays > 0) findings.add('cash_out_not_allowed', 'error', rules.reference);
  const first = [...input.periods].sort((a, b) => LocalDate.compare(a.startsOn, b.startsOn))[0];
  return {
    status: 'reviewed',
    issues: findings.issues,
    acceptances: [],
    periods: input.periods.map(period => ({ startsOn: period.startsOn, endsOn: period.endsOn, days: daysIn(period), lateDays: 0, payBy: period.startsOn })),
    notice: { days: 0, latestOn: first?.startsOn ?? input.decidedOn },
    cashOut: { maxDays: 0, requestBy: null },
    pins,
  };
}
