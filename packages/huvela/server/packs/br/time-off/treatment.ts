/**
 * The `br` Country Pack's implementation of the `time-off.treatment` port
 * (CLT arts. 473 and 476; Lei 8.213/1991): how a statutory absence splits
 * into segments and the legal treatment of each, pinned by the area on the segment.
 *
 * - Sickness and work accident: the employer pays the first 15 consecutive days (fewer when a
 *   linked earlier spell already used some), an `employer_paid` segment that interrupts the
 *   contract and is final; from the 16th day a `benefit_pending` segment, payer `pending`,
 *   provisional, until the benefit decision is recorded.
 * - Other statutory types: one `main` segment with the treatment of the type.
 * - An Organization type: one segment from the effects it declares; a counted effect the
 *   Organization did not declare is `needs_review`.
 *
 * Every rule here needs specialist validation. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import {
  type AbsenceTreatmentPort, type Counts, type PlannedSegment, type SegmentPlanInput, type Treatment, absenceTreatmentPort,
} from '../../../areas/time-off/ports';
import { br } from '../pack';

const BASIS = 'huvela.pack.br.time_off.treatment';

/** The employer's days of a sickness or accident before the benefit (Lei 8.213/1991, art. 60, § 3º). */
const EMPLOYER_DAYS = 15;

interface Shape {
  readonly contractEffect: Treatment['contractEffect'];
  readonly payer: Treatment['payer'];
  readonly serviceTimeCounts: Counts;
  readonly countsForVacationAcquisition: Counts;
  readonly countsForAnnualBonus: Counts;
  readonly depositsDue: Counts;
  readonly status: Treatment['status'];
  readonly basis: string;
  readonly legalSource: string | null;
}

const paidInterruption = (basis: string, legalSource: string): Shape => ({
  contractEffect: 'interruption',
  payer: 'employer',
  serviceTimeCounts: true,
  countsForVacationAcquisition: true,
  countsForAnnualBonus: true,
  depositsDue: true,
  status: 'final',
  basis,
  legalSource,
});

const unpaidSuspension = (basis: string, legalSource: string | null): Shape => ({
  contractEffect: 'suspension',
  payer: 'none',
  serviceTimeCounts: false,
  countsForVacationAcquisition: false,
  countsForAnnualBonus: false,
  depositsDue: false,
  status: 'final',
  basis,
  legalSource,
});

/** The treatment of the single segment of each statutory type, by type code. */
const SINGLE: Readonly<Record<string, Shape>> = {
  'br.vacation': paidInterruption('vacation', 'CLT, arts. 129 e 130'),
  'br.maternity': {
    ...paidInterruption('maternity', 'CLT, art. 392; Lei 8.213/1991, art. 72, § 1º'),
    payer: 'employer_reimbursed',
  },
  'br.paternity': paidInterruption('paternity', 'CLT, art. 473, III'),
  'br.bereavement': paidInterruption('justified_absence', 'CLT, art. 473, I'),
  'br.marriage': paidInterruption('justified_absence', 'CLT, art. 473, II'),
  'br.blood_donation': paidInterruption('justified_absence', 'CLT, art. 473, IV'),
  'br.electoral_registration': paidInterruption('justified_absence', 'CLT, art. 473, V'),
  'br.prenatal_appointment': paidInterruption('justified_absence', 'CLT, art. 473, IX'),
  'br.child_medical_followup': paidInterruption('justified_absence', 'CLT, art. 473, X'),
  'br.partner_prenatal': paidInterruption('justified_absence', 'CLT, art. 473, XI'),
  'br.cancer_screening': paidInterruption('justified_absence', 'CLT, art. 473, XII'),
  'br.military_service': {
    contractEffect: 'suspension',
    payer: 'none',
    serviceTimeCounts: true,
    countsForVacationAcquisition: 'needs_review',
    countsForAnnualBonus: 'needs_review',
    depositsDue: true,
    status: 'final',
    basis: 'military_service',
    legalSource: 'CLT, arts. 4º, § 1º, 132 e 472',
  },
  'br.paid_leave': {
    ...paidInterruption('paid_leave', 'CLT, art. 133, II'),
    // More than 30 days of paid leave in an acquisition period loses it (art. 133, II): the regime decides.
    countsForVacationAcquisition: 'needs_review',
  },
  'br.unpaid_leave': unpaidSuspension('unpaid_leave', null),
  'br.unjustified': {
    ...unpaidSuspension('unjustified', 'Lei 605/1949, art. 6º; CLT, art. 130'),
    // A month with fewer than 15 days worked loses its twelfth of the annual bonus: payroll decides.
    countsForAnnualBonus: 'needs_review',
  },
  'br.disciplinary_suspension': unpaidSuspension('disciplinary_suspension', 'CLT, art. 474'),
  'br.officer_suspension': {
    ...unpaidSuspension('officer_suspension', 'TST, Súmula 269'),
    serviceTimeCounts: 'needs_review',
  },
  'br.union_mandate': {
    ...unpaidSuspension('union_mandate', 'CLT, art. 543, § 2º'),
    serviceTimeCounts: 'needs_review',
  },
};

const UNKNOWN: Shape = {
  contractEffect: 'interruption',
  payer: 'pending',
  serviceTimeCounts: 'needs_review',
  countsForVacationAcquisition: 'needs_review',
  countsForAnnualBonus: 'needs_review',
  depositsDue: 'needs_review',
  status: 'provisional',
  basis: 'unknown_type',
  legalSource: null,
};

const treatmentOf = (shape: Shape): Treatment => ({
  contractEffect: shape.contractEffect,
  payer: shape.payer,
  serviceTimeCounts: shape.serviceTimeCounts,
  countsForVacationAcquisition: shape.countsForVacationAcquisition,
  countsForAnnualBonus: shape.countsForAnnualBonus,
  depositsDue: shape.depositsDue,
  status: shape.status,
  basisKey: `${BASIS}.${shape.basis}`,
  legalSource: shape.legalSource,
  pack: br.code,
  release: br.release,
  pins: [],
});

/**
 * A sickness or a work accident: the employer's days, then the benefit pending a decision. The
 * leave rules (`./leaves.ts`) start from the same split, so a sickness whose benefit nobody decided
 * yet keeps the segments the absence core wrote.
 */
export function incapacitySegments(input: Pick<SegmentPlanInput, 'startsOn' | 'endsOn' | 'partialDay' | 'employerPaidDaysUsed'>, accident: boolean): readonly PlannedSegment[] {
  const employerDays = Math.max(0, EMPLOYER_DAYS - input.employerPaidDaysUsed);
  const legalSource = accident ? 'Lei 8.213/1991, arts. 19 e 60, § 3º' : 'Lei 8.213/1991, art. 60, § 3º';
  const employer = paidInterruption(accident ? 'accident_employer_paid' : 'sickness_employer_paid', legalSource);
  const pending: Shape = {
    contractEffect: 'suspension',
    payer: 'pending',
    // An accident leave counts as service and keeps the deposits due (CLT, art. 4º, § 1º; Lei 8.036/1990, art. 15, § 5º).
    serviceTimeCounts: accident ? true : 'needs_review',
    countsForVacationAcquisition: 'needs_review',
    countsForAnnualBonus: 'needs_review',
    depositsDue: accident,
    status: 'provisional',
    basis: accident ? 'accident_benefit_pending' : 'sickness_benefit_pending',
    legalSource: 'Lei 8.213/1991, arts. 59 e 60',
  };
  if (input.partialDay) return [{ kind: 'employer_paid', startsOn: input.startsOn, endsOn: input.endsOn, treatment: treatmentOf(employer) }];
  if (employerDays === 0) return [{ kind: 'benefit_pending', startsOn: input.startsOn, endsOn: input.endsOn, treatment: treatmentOf(pending) }];
  const lastEmployerDay = LocalDate.addDays(input.startsOn, employerDays - 1);
  if (input.endsOn !== null && input.endsOn <= lastEmployerDay) {
    return [{ kind: 'employer_paid', startsOn: input.startsOn, endsOn: input.endsOn, treatment: treatmentOf(employer) }];
  }
  return [
    { kind: 'employer_paid', startsOn: input.startsOn, endsOn: lastEmployerDay, treatment: treatmentOf(employer) },
    { kind: 'benefit_pending', startsOn: LocalDate.addDays(lastEmployerDay, 1), endsOn: input.endsOn, treatment: treatmentOf(pending) },
  ];
}

/** An Organization type: its declared effects; what it did not declare is for review. */
function declaredSegment(input: SegmentPlanInput): PlannedSegment {
  const effects = input.type.effects;
  if (!effects) return { kind: 'main', startsOn: input.startsOn, endsOn: input.endsOn, treatment: treatmentOf(UNKNOWN) };
  const paid = effects.pay !== 'unpaid';
  return {
    kind: 'main',
    startsOn: input.startsOn,
    endsOn: input.endsOn,
    treatment: treatmentOf({
      contractEffect: paid ? 'interruption' : 'suspension',
      payer: paid ? 'employer' : 'none',
      serviceTimeCounts: effects.countsAsService,
      countsForVacationAcquisition: 'needs_review',
      countsForAnnualBonus: 'needs_review',
      depositsDue: paid ? true : 'needs_review',
      status: 'final',
      basis: paid ? 'organization_paid' : 'organization_unpaid',
      legalSource: null,
    }),
  };
}

function segments(input: SegmentPlanInput): readonly PlannedSegment[] {
  if (input.type.source === 'organization') return [declaredSegment(input)];
  if (input.type.code === 'br.sickness') return incapacitySegments(input, false);
  if (input.type.code === 'br.work_accident') return incapacitySegments(input, true);
  const shape = SINGLE[input.type.code] ?? UNKNOWN;
  return [{ kind: 'main', startsOn: input.startsOn, endsOn: input.endsOn, treatment: treatmentOf(shape) }];
}

const implementation: AbsenceTreatmentPort = { segments };

export const brAbsenceTreatment = implementPort(br, absenceTreatmentPort, implementation, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.notes.treatment_needs_validation'],
});
