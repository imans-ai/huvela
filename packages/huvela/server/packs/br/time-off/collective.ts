/**
 * The `br` Country Pack's review of a Collective Absence: the `time-off.collective` port, as a pure
 * function of the CLT vacation dataset in force on the first day (`time-off.clt-vacation`, its
 * `collective`, `bands`, `loss` and `proportional` figures). Registered from the `time-off` area's
 * composition. Rules from CLT arts. 139 to 141 and 133; not legal advice.
 *
 * Collective vacation (a type of category `vacation`):
 * - at most `collective.maxPeriodsPerYear` collective periods in a calendar year, counting the
 *   Legal Entity's other approved or applied ones, and each of at least `collective.minDays`
 *   calendar days (art. 139, §1º): `error`;
 * - a relationship that is not an employee's (an intern's recess, an officer) is not under the CLT
 *   regime: excluded, to be programmed individually;
 * - a member already away on another absence is excluded and programmed individually later;
 * - a member with less than twelve months of service takes proportional days (the months of the
 *   period in course with more than fourteen days, at the band of their unjustified absences) and a
 *   new acquisition period starts on the first day (art. 140);
 * - the days beyond what the member holds (their vested balance, or the proportional days) are paid
 *   leave, with a warning when that paid leave passes the thirty days that lose the period
 *   (art. 133, II).
 *
 * Another type (a paid stoppage recorded as paid leave): no vacation rule applies; members away are
 * excluded, and a stoppage longer than the loss threshold is warned. The communications to the
 * labour authority and the unions and the posting at the workplace are Formalities of the
 * Collective Absence (`./formalities.ts`). Selling days is never offered in a collective.
 */
import {
  type CollectiveAbsenceRules, type CollectiveIssue, type CollectiveMemberFacts, type CollectiveMemberOutcome, type CollectiveReview, type CollectiveReviewInput,
  collectiveAbsencePort,
} from '../../../areas/time-off/ports';
import { type DatasetPin, implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';
import { brCltVacationDataset } from './regimes';
import type { NeedsValidation } from '../needs-validation';
import { bandDays, decimalDays, monthsCounted } from './vacation/acquisition';
import type { BrCltVacationRules } from './vacation/content';

/** The type the days beyond a member's balance are recorded under (Tabela 18 motive 16). */
export const PAID_LEAVE_TYPE = 'br.paid_leave';

/** What a specialist must confirm about the collective review; part of the pack's list. Not legal advice. */
export const BR_COLLECTIVE_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.time-off.collective-proportional-rounding',
    point: 'Proportional days in a collective vacation (CLT art. 140) for a worker with less than twelve months.',
    reading: 'The days are the band of the unjustified absences of the period in course times its months with more than fourteen days, over twelve, to four decimal places; the worker takes the whole days and the fraction stays on the lot.',
    source: 'CLT arts. 139 and 140.',
    confirm: 'Whether the fraction is rounded, paid or kept, and whether the band applies to proportional collective days.',
  },
  {
    id: 'br.time-off.collective-new-period-start',
    point: 'The new acquisition period after a collective vacation taken with proportional days (CLT art. 140).',
    reading: 'The period in course ends the day before the collective vacation and the new one starts on the day the worker returns, as art. 140 is read here ("inicia-se novo aquisitivo após o retorno").',
    source: 'CLT art. 140.',
    confirm: 'Whether the new period starts on the first day of the collective vacation instead, so that its days count in the new period.',
  },
  {
    id: 'br.time-off.collective-excess-paid-leave',
    point: 'Days of a collective vacation beyond what a worker holds.',
    reading: 'They are recorded as paid leave (Tabela 18 motive 16), never as a negative balance or vacation in advance, with a warning when that paid leave passes the thirty days of art. 133, II.',
    source: 'CLT arts. 133, II, and 139 to 141; no negative balance without an express rule.',
    confirm: 'Whether paid leave given in a collective shutdown counts towards the thirty days of art. 133, II for the period that follows.',
  },
];

const daysOf = (period: { startsOn: LocalDate; endsOn: LocalDate }) => LocalDate.daysBetween(period.startsOn, period.endsOn) + 1;

function periodIssues(rules: BrCltVacationRules, input: CollectiveReviewInput): CollectiveIssue[] {
  const issues: CollectiveIssue[] = [];
  const perYear = new Map<number, number>();
  for (const period of [...input.otherPeriods, ...input.periods]) {
    const year = LocalDate.parts(period.startsOn).year;
    perYear.set(year, (perYear.get(year) ?? 0) + 1);
  }
  for (const [year, count] of [...perYear].sort((a, b) => a[0] - b[0])) {
    if (count > rules.collective.maxPeriodsPerYear) {
      issues.push({ code: 'too_many_periods', level: 'error', params: { year, count, max: rules.collective.maxPeriodsPerYear }, reference: rules.collective.reference });
    }
  }
  input.periods.forEach((period, index) => {
    const days = daysOf(period);
    if (days < rules.collective.minDays) {
      issues.push({ code: 'period_too_short', level: 'error', params: { period: index + 1, days, min: rules.collective.minDays }, reference: rules.collective.reference });
    }
  });
  return issues;
}

// needs-validation: br.time-off.collective-proportional-rounding
/** What a member of a collective vacation holds for it, as a decimal, or `null` when unknown. */
function heldDays(rules: BrCltVacationRules, member: CollectiveMemberFacts, proportional: boolean): string | null {
  if (!proportional) return member.vestedDays === null ? null : String(member.vestedDays);
  if (!member.accruing) return null;
  const lastDay = LocalDate.addDays(member.firstDay, -1);
  if (LocalDate.compare(lastDay, member.accruing.earnFrom) < 0) return '0';
  const avos = monthsCounted(member.accruing.earnFrom, lastDay, rules.proportional.monthFractionDaysAbove, rules.acquisition.months);
  return decimalDays(bandDays(rules, member.accruing.unjustified) * avos, rules.acquisition.months);
}

function vacationMember(rules: BrCltVacationRules, member: CollectiveMemberFacts): CollectiveMemberOutcome {
  const out = (exclusion: string): CollectiveMemberOutcome => ({ relationshipId: member.relationshipId, outcome: 'exclude', exclusion, proportional: false, entitledDays: null, paidLeaveDays: 0, warnings: [] });
  if (member.kind !== 'employee') return out('not_covered');
  if (member.onLeave) return out('on_leave');
  const proportional = LocalDate.compare(LocalDate.addMonths(member.startedOn, rules.acquisition.months), member.firstDay) > 0;
  const held = heldDays(rules, member, proportional);
  const warnings: string[] = [];
  let paidLeaveDays = 0;
  if (held === null) {
    warnings.push('balance_unknown');
  }
  else {
    // needs-validation: br.time-off.collective-excess-paid-leave
    paidLeaveDays = Math.max(0, member.days - Math.floor(Number(held)));
    if (paidLeaveDays > rules.loss.paidLeaveDays) warnings.push('paid_leave_loses_period');
  }
  if (proportional) warnings.push('new_acquisition_period');
  return { relationshipId: member.relationshipId, outcome: 'include', exclusion: null, proportional, entitledDays: held, paidLeaveDays, warnings };
}

function stoppageMember(rules: BrCltVacationRules, input: CollectiveReviewInput, member: CollectiveMemberFacts): CollectiveMemberOutcome {
  if (member.onLeave) return { relationshipId: member.relationshipId, outcome: 'exclude', exclusion: 'on_leave', proportional: false, entitledDays: null, paidLeaveDays: 0, warnings: [] };
  const warnings = input.typeCode === PAID_LEAVE_TYPE && member.days > rules.loss.paidLeaveDays ? ['paid_leave_loses_period'] : [];
  return { relationshipId: member.relationshipId, outcome: 'include', exclusion: null, proportional: false, entitledDays: null, paidLeaveDays: 0, warnings };
}

/** The review, for a dataset version already read. */
export function reviewCollectiveAbsence(rules: BrCltVacationRules, input: CollectiveReviewInput, pins: readonly DatasetPin[]): CollectiveReview {
  const vacation = input.category === 'vacation';
  return {
    status: 'reviewed',
    issues: vacation ? periodIssues(rules, input) : [],
    members: input.members.map(member => (vacation ? vacationMember(rules, member) : stoppageMember(rules, input, member))),
    paidLeaveTypeCode: PAID_LEAVE_TYPE,
    pins,
  };
}

const rules: CollectiveAbsenceRules = {
  review(input) {
    const first = input.periods.map(period => period.startsOn).sort()[0];
    if (!first) return { status: 'reviewed', issues: [], members: [], paidLeaveTypeCode: PAID_LEAVE_TYPE, pins: [] };
    const found = readDataset(brCltVacationDataset, first);
    if (found.status === 'stale_dataset') return { status: 'stale_dataset', key: found.key, coverageUntil: found.coverageUntil };
    if (found.status !== 'found') return { status: 'stale_dataset', key: brCltVacationDataset.dataset.key, coverageUntil: first };
    return reviewCollectiveAbsence(found.content, input, [found.pin]);
  },
};

export const brCollectiveAbsence = implementPort(br, collectiveAbsencePort, rules, {
  from: '2017-11-11',
  level: 'partial',
  notes: ['huvela.pack.br.time_off.collective.capability'],
});
