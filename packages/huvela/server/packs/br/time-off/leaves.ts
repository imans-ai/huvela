/**
 * The `br` Country Pack's implementation of the `time-off.leaves` port: sickness and accident split
 * into an employer-paid and a benefit stretch, the employer-paid days linked spells use up, the
 * return-exam threshold, parental leaves from the dated durations and the justified absences of CLT
 * art. 473 with their caps.
 *
 * Every number comes from `./datasets/leaves.ts`, read by the date of the fact, and every answer
 * carries the pins of what it read. Unverified points are raised as
 * `needs_review` issues instead of being settled here (the Lei 15.371/2026 transition, the
 * hospitalisation threshold of ADI 6.327, joint adoption in 2026, the payer of days 16 onward while
 * the benefit is pending). Not legal advice.
 */
import { type DatasetPin, implementPort, readDataset } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import {
  type JustifiedAbsenceRule, type LeaveIssue, type LeavesPort, type ParentalFacts, type ParentalPlan, type PlannedSegment, type SicknessFacts, type SicknessSplit,
  type Treatment, type WindowCap, leavesPort,
} from '../../../areas/time-off/ports';
import { br } from '../pack';
import { type LeaveRulesContent, type ParentalDurationsContent, brLeaveDatasets, brLeaveRules, brParentalDurations } from './datasets/leaves';
import { incapacitySegments } from './treatment';

const ISSUES = 'huvela.pack.br.time_off.leaves.issues';

const issue = (code: string, level: LeaveIssue['level'], params?: Readonly<Record<string, string | number>>): LeaveIssue => ({
  code,
  level,
  messageKey: `${ISSUES}.${code}`,
  ...(params ? { params } : {}),
});

type Shape = Omit<Treatment, 'basisKey' | 'legalSource' | 'pack' | 'release' | 'pins'>;

const TREATMENT_KEYS = 'huvela.pack.br.time_off.leaves.treatment';

/** A treatment as the absence core pins it, with its basis, legal source and the datasets read. */
const treated = (shape: Shape, basis: string, legalSource: string | null, pins: readonly DatasetPin[]): Treatment => ({
  ...shape,
  basisKey: `${TREATMENT_KEYS}.${basis}`,
  legalSource,
  pack: br.code,
  release: br.release,
  pins,
});

/** Days 1 to 15 of a sickness or accident, the employer's (Lei 8.213 art. 60, § 3º). */
const EMPLOYER_PAID: Shape = {
  contractEffect: 'interruption',
  payer: 'employer',
  serviceTimeCounts: true,
  countsForVacationAcquisition: true,
  countsForAnnualBonus: true,
  depositsDue: true,
  status: 'final',
};

/** From day 16 while the benefit is not decided: nobody is the payer yet */
const benefitPending = (accident: boolean): Shape => ({
  contractEffect: 'suspension',
  payer: 'pending',
  serviceTimeCounts: accident ? true : 'needs_review',
  countsForVacationAcquisition: 'needs_review',
  countsForAnnualBonus: 'needs_review',
  depositsDue: accident,
  status: 'provisional',
});

/** A granted benefit: the contract is suspended (CLT art. 476); an accident counts as service and keeps the deposits. */
const benefitGranted = (accident: boolean): Shape => ({
  contractEffect: 'suspension',
  payer: 'social_security',
  serviceTimeCounts: accident ? true : 'needs_review',
  // More than six months of benefit in an acquisition period loses it (CLT art. 133, IV): the regime decides.
  countsForVacationAcquisition: 'needs_review',
  countsForAnnualBonus: 'needs_review',
  depositsDue: accident,
  status: 'final',
});

const DENIED_UNPAID: Shape = {
  contractEffect: 'suspension',
  payer: 'none',
  serviceTimeCounts: false,
  countsForVacationAcquisition: 'needs_review',
  countsForAnnualBonus: 'needs_review',
  depositsDue: false,
  status: 'final',
};
const DENIED_UNJUSTIFIED: Shape = {
  contractEffect: 'suspension',
  payer: 'none',
  serviceTimeCounts: false,
  countsForVacationAcquisition: false,
  countsForAnnualBonus: 'needs_review',
  depositsDue: false,
  status: 'final',
};

/** Maternity pay: paid by the employer and offset against contributions */
const MATERNITY: Shape = {
  contractEffect: 'interruption',
  payer: 'employer_reimbursed',
  serviceTimeCounts: true,
  countsForVacationAcquisition: true,
  countsForAnnualBonus: true,
  depositsDue: true,
  status: 'final',
};

/** Paternity from 2027: the salário-paternidade of Lei 15.371/2026; who pays is still to be validated. */
const PATERNITY_BENEFIT: Shape = { ...MATERNITY, status: 'provisional' };

const BENEFIT_SOURCE = 'Lei 8.213/1991, arts. 59 e 60';

const end = (start: LocalDate, days: number): LocalDate => LocalDate.addDays(start, days - 1);
const lengthOf = (from: LocalDate, to: LocalDate): number => LocalDate.daysBetween(from, to) + 1;

function rulesOn(on: LocalDate): { content: LeaveRulesContent; pin: DatasetPin } | null {
  const found = readDataset(brLeaveRules, on);
  return found.status === 'found' ? { content: found.content, pin: found.pin } : null;
}

function durationsOn(on: LocalDate): { content: ParentalDurationsContent; pin: DatasetPin } | null {
  const found = readDataset(brParentalDurations, on);
  return found.status === 'found' ? { content: found.content, pin: found.pin } : null;
}

// ---------------------------------------------------------------------------------------------
// Sickness and accident

function sicknessSplit(facts: SicknessFacts): SicknessSplit {
  const accident = facts.category === 'work_accident';
  // The absence core's split, unchanged while no benefit is decided (needs-validation: br.time-off.sickness-benefit-pending).
  const base = incapacitySegments({ startsOn: facts.startsOn, endsOn: facts.endsOn, partialDay: false, employerPaidDaysUsed: facts.employerPaidDaysUsed }, accident);
  const rules = rulesOn(facts.startsOn);
  const pins = rules ? [rules.pin] : [];
  const issues: LeaveIssue[] = rules ? [] : [issue('dataset_unavailable', 'needs_review', { on: facts.startsOn })];
  const pendingStretch = base.find(stretch => stretch.kind === 'benefit_pending');
  if (!pendingStretch) return { stretches: base, benefitFrom: null, benefitKind: null, pins, issues };

  const benefitFrom = pendingStretch.startsOn;
  const benefitKind = accident ? 'temporary_incapacity_accident' : 'temporary_incapacity';
  const employer = base.filter(stretch => stretch.kind !== 'benefit_pending');
  const stretch = (kind: string, startsOn: LocalDate, endsOn: LocalDate | null, shape: Shape, basis: string, source: string | null): PlannedSegment => ({
    kind,
    startsOn,
    endsOn,
    treatment: treated(shape, basis, source, pins),
  });
  const benefit = facts.benefit;
  const state = benefit?.state ?? 'to_request';

  if (state === 'granted' || state === 'ceased') {
    const stretches: PlannedSegment[] = [...employer];
    const grantedFrom = benefit?.grantedFrom && benefit.grantedFrom > benefitFrom ? benefit.grantedFrom : benefitFrom;
    if (grantedFrom > benefitFrom) {
      stretches.push({ ...pendingStretch, endsOn: LocalDate.addDays(grantedFrom, -1) });
      issues.push(issue('benefit_granted_later', 'needs_review', { from: benefitFrom, grantedFrom }));
    }
    const ceasedOn = state === 'ceased' ? benefit?.ceasedOn ?? null : null;
    const ceasesInside = ceasedOn !== null && (facts.endsOn === null || ceasedOn < facts.endsOn);
    stretches.push(stretch('benefit_granted', grantedFrom, ceasesInside ? ceasedOn : facts.endsOn, benefitGranted(accident), 'benefit_granted', BENEFIT_SOURCE));
    if (ceasesInside) {
      stretches.push(stretch('after_cessation', LocalDate.addDays(ceasedOn, 1), facts.endsOn, benefitPending(accident), 'after_cessation', null));
      issues.push(issue('return_case_needed', 'needs_review', { ceasedOn }));
    }
    return { stretches, benefitFrom, benefitKind, pins, issues };
  }
  if (state === 'denied') {
    const outcome = benefit?.denialOutcome ?? null;
    const after = (kind: string, shape: Shape, source: string | null) => [...employer, stretch(kind, benefitFrom, facts.endsOn, shape, kind, source)];
    if (outcome === 'employer_paid_leave') return { stretches: after('employer_paid_after_denial', EMPLOYER_PAID, null), benefitFrom, benefitKind, pins, issues };
    if (outcome === 'unpaid_leave') return { stretches: after('unpaid_after_denial', DENIED_UNPAID, null), benefitFrom, benefitKind, pins, issues };
    if (outcome === 'unjustified') return { stretches: after('unjustified_after_denial', DENIED_UNJUSTIFIED, 'Lei 605/1949, art. 6º'), benefitFrom, benefitKind, pins, issues };
    issues.push(issue(outcome === 'appeal' ? 'benefit_appeal' : 'denial_outcome_required', 'needs_review'));
    return { stretches: base, benefitFrom, benefitKind, pins, issues };
  }
  issues.push(issue('benefit_pending', 'needs_review', { from: benefitFrom }));
  return { stretches: base, benefitFrom, benefitKind, pins, issues };
}

/** The employer-paid days linked spells used up (needs-validation: br.time-off.sickness-aggregation). */
function employerPaidDaysUsed(spells: readonly { readonly startsOn: LocalDate; readonly endsOn: LocalDate }[], startsOn: LocalDate): { days: number; windowDays: number } {
  const rules = rulesOn(startsOn);
  if (!rules) return { days: 0, windowDays: 0 };
  const { employerPaidDays, aggregationWindowDays } = rules.content;
  // Walk back from the new spell: each earlier spell counts while it ended inside the window of the next one.
  const earlier = [...spells].filter(spell => spell.endsOn < startsOn).sort((a, b) => LocalDate.compare(b.endsOn, a.endsOn));
  let anchor = startsOn;
  let days = 0;
  for (const spell of earlier) {
    if (LocalDate.daysBetween(spell.endsOn, anchor) > aggregationWindowDays) break;
    days += lengthOf(spell.startsOn, spell.endsOn);
    anchor = spell.startsOn;
  }
  return { days: Math.min(days, employerPaidDays), windowDays: aggregationWindowDays };
}

function returnExamRequired(input: { category: string; startsOn: LocalDate; endsOn: LocalDate }): boolean {
  const rules = rulesOn(input.startsOn);
  if (!rules) return false;
  return rules.content.returnExamCategories.includes(input.category) && lengthOf(input.startsOn, input.endsOn) >= rules.content.returnExamThresholdDays;
}

// ---------------------------------------------------------------------------------------------
// Parental leaves

const PATERNITY_LAW_CHANGE = LocalDate.parse('2027-01-01');

function parentalPlan(facts: ParentalFacts): ParentalPlan {
  const eventDate = facts.eventOn ?? facts.expectedOn ?? facts.leaveStart;
  const durations = durationsOn(eventDate);
  const issues: LeaveIssue[] = [];
  const paternityRole = facts.role === 'other_parent' && (facts.event === 'birth' || facts.event === 'stillbirth');
  const typeCode = paternityRole ? 'br.paternity' : 'br.maternity';
  if (!durations) {
    return {
      startsOn: facts.leaveStart,
      endsOn: facts.leaveStart,
      stretches: [],
      statutoryDays: 0,
      extensionDays: 0,
      typeCode,
      pins: [],
      issues: [issue('dataset_unavailable', 'error', { on: eventDate })],
    };
  }
  const { maternity, paternity } = durations.content;
  const stretches: PlannedSegment[] = [];
  const pins = [durations.pin];
  const segment = (kind: string, startsOn: LocalDate, endsOn: LocalDate, shape: Shape, source: string | null): PlannedSegment => ({
    kind,
    startsOn,
    endsOn,
    treatment: treated(shape, kind, source, pins),
  });
  let cursor = facts.leaveStart;
  let statutoryDays: number;
  let statutoryKind: string;
  let statutoryShape: Shape;
  let statutorySource: string;

  if (paternityRole) {
    statutoryDays = paternity.days;
    statutoryKind = 'paternity';
    statutoryShape = eventDate >= PATERNITY_LAW_CHANGE ? PATERNITY_BENEFIT : EMPLOYER_PAID;
    statutorySource = paternity.source;
    if (paternity.conditional) issues.push(issue('paternity_conditional', 'needs_review', { days: paternity.days }));
    if (eventDate >= PATERNITY_LAW_CHANGE) issues.push(issue('paternity_pay_unverified', 'needs_review'));
    if (facts.eventOn !== null && facts.expectedOn !== null && (facts.eventOn < PATERNITY_LAW_CHANGE) !== (facts.expectedOn < PATERNITY_LAW_CHANGE)) {
      issues.push(issue('birth_around_law_change', 'needs_review'));
    }
  }
  else if (facts.event === 'miscarriage') {
    statutoryDays = maternity.miscarriageDays;
    statutoryKind = 'miscarriage_rest';
    statutoryShape = { ...MATERNITY, status: 'provisional' };
    statutorySource = 'CLT, art. 395';
    issues.push(issue('miscarriage_payer_unverified', 'needs_review'));
  }
  else if (facts.event === 'adoption' || facts.event === 'guardianship') {
    statutoryDays = maternity.adoptionDays;
    statutoryKind = 'adoption';
    statutoryShape = MATERNITY;
    statutorySource = 'CLT, arts. 392 a 396';
    // needs-validation: br.time-off.joint-adoption-2026
    if (eventDate < PATERNITY_LAW_CHANGE) issues.push(issue('joint_adoption_2026', 'needs_review'));
  }
  else {
    statutoryDays = facts.event === 'stillbirth' ? maternity.stillbirthDays : maternity.birthDays;
    statutoryKind = 'maternity';
    statutoryShape = MATERNITY;
    statutorySource = 'CLT, art. 392; Lei 8.213/1991, art. 71';
    const reference = facts.eventOn ?? facts.expectedOn;
    if (reference !== null) {
      const earliest = LocalDate.addDays(reference, -maternity.startWindowBeforeBirthDays);
      if (facts.leaveStart < earliest || (facts.eventOn !== null && facts.leaveStart > facts.eventOn)) {
        issues.push(issue('maternity_start_window', facts.eventOn !== null ? 'error' : 'warning', { earliest, birth: reference }));
      }
    }
    else {
      issues.push(issue('birth_date_unknown', 'needs_review'));
    }
    const stay = facts.hospitalisation;
    if (stay) {
      if (stay.dischargedOn === null) {
        issues.push(issue('hospitalisation_open', 'needs_review'));
      }
      else if (lengthOf(stay.from, stay.dischargedOn) > maternity.hospitalisationThresholdDays) {
        const hospitalisedTo = stay.dischargedOn < cursor ? null : stay.dischargedOn;
        if (hospitalisedTo !== null) {
          stretches.push(segment('hospitalisation', cursor, hospitalisedTo, MATERNITY, 'STF, ADI 6.327'));
          cursor = LocalDate.addDays(hospitalisedTo, 1);
        }
        issues.push(issue('hospitalisation_threshold_unverified', 'needs_review', { days: maternity.hospitalisationThresholdDays }));
      }
    }
  }

  const statutoryEnd = end(cursor, statutoryDays);
  stretches.push(segment(statutoryKind, cursor, statutoryEnd, statutoryShape, statutorySource));
  cursor = LocalDate.addDays(statutoryEnd, 1);

  // needs-validation: br.time-off.empresa-cidada-eligibility
  let extensionDays = 0;
  if (facts.extensionRequested && facts.event !== 'miscarriage') {
    if (facts.employerEnrolled === false) {
      issues.push(issue('employer_not_enrolled', 'error'));
    }
    else {
      // The enrolment is a dated setting of the Legal Entity; until the pack declares it, HR's request stands, for review.
      if (facts.employerEnrolled === null) issues.push(issue('employer_enrolment_unknown', 'needs_review'));
      extensionDays = paternityRole ? paternity.extensionDays : maternity.extensionDays;
      const extensionEnd = end(cursor, extensionDays);
      stretches.push(segment(paternityRole ? 'paternity_extension' : 'maternity_extension', cursor, extensionEnd, EMPLOYER_PAID, 'Lei 11.770/2008'));
      cursor = LocalDate.addDays(extensionEnd, 1);
    }
  }
  if (facts.extraDays > 0) {
    const extraEnd = end(cursor, facts.extraDays);
    stretches.push(segment('agreement_extension', cursor, extraEnd, EMPLOYER_PAID, null));
    extensionDays += facts.extraDays;
    cursor = LocalDate.addDays(extraEnd, 1);
  }
  return {
    startsOn: facts.leaveStart,
    endsOn: LocalDate.addDays(cursor, -1),
    stretches,
    statutoryDays,
    extensionDays,
    typeCode,
    pins,
    issues,
  };
}

// ---------------------------------------------------------------------------------------------
// Justified absences and caps

function justifiedAbsences(on: LocalDate): readonly JustifiedAbsenceRule[] {
  const rules = rulesOn(on);
  if (!rules) return [];
  return rules.content.justifiedAbsences.map(row => ({
    typeCode: row.typeCode,
    days: row.days,
    consecutive: row.consecutive,
    cap: row.cap,
    parameter: row.parameter,
    legalSource: row.legalSource,
  }));
}

/** The cap of a type (needs-validation: br.time-off.justified-absence-caps). */
function windowCap(typeCode: string, on: LocalDate): WindowCap | null {
  return justifiedAbsences(on).find(rule => rule.typeCode === typeCode)?.cap ?? null;
}

const leaves: LeavesPort = {
  sicknessSplit,
  employerPaidDaysUsed,
  returnExamRequired,
  parentalPlan,
  justifiedAbsences,
  windowCap,
};

/** The leave rules for Brazil; the points listed in the notes answer `needs_review`. */
export const brLeaves = implementPort(br, leavesPort, leaves, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.leaves.notes.needs_review_points', 'huvela.pack.br.time_off.leaves.notes.no_zika_automation'],
});

export { brLeaveDatasets };
