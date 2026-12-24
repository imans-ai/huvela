/**
 * The `br` Country Pack's implementation of the `time-off.formalities` port (ADR 0034): the steps
 * an Absence requires in Brazil, completed by the area that owns each act or recorded locally by HR
 * while that area does not exist.
 *
 * - Sickness and work accident: the certificate received, the benefit request and its decision when
 *   the absence reaches the benefit, the accident report (CAT) for an accident, the return exam
 *   after 30 days or more (NR-7) and the leave filing (S-2230) when reportable.
 * - Parental leaves: the evidence of the event, the leave filing and the return exam (NR-7 covers
 *   birth).
 * - Vacation: the notice 30 days before (CLT art. 135), the payment and the receipt two days before
 *   the start, brought back to a business day (art. 145).
 * - A disciplinary suspension: the written notice.
 * - A Collective Absence: the communications to the labour authority and to the unions 15 days
 *   before and the posting at the workplace (art. 139).
 *
 * The S-2230 deadlines per motive are not confirmed (the research reached only secondary sources),
 * so the filing carries no due rule. Not legal advice.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type FormalitiesPort, type FormalitySpec, type FormalitySubject, formalitiesPort } from '../../../areas/time-off/ports';
import { br } from '../pack';

const SOURCES = 'huvela.pack.br.time_off.formalities.sources';

const step = (code: string, kind: FormalitySpec['kind'], due: FormalitySpec['due'], responsible: FormalitySpec['responsible'], sensitive: boolean, source: string): FormalitySpec => ({
  code,
  kind,
  due,
  responsible,
  sensitive,
  sourceKey: `${SOURCES}.${source}`,
});

const NONE = { kind: 'none' } as const;
const at = (anchor: 'start' | 'end' | 'return' | 'benefit_from' | 'recorded', days: number, unit: 'calendar' | 'business' = 'calendar', roll: 'none' | 'previous_business_day' = 'none') => ({
  kind: 'offset' as const,
  anchor,
  days,
  unit,
  roll,
});

const VACATION_CATEGORY = 'vacation';
const SICKNESS_CATEGORIES = ['sickness', 'work_accident'];

function absenceSteps(subject: Extract<FormalitySubject, { kind: 'absence' }>): FormalitySpec[] {
  const steps: FormalitySpec[] = [];
  if (SICKNESS_CATEGORIES.includes(subject.category)) {
    steps.push(step('certificate_received', 'document', at('start', 0), 'hr', true, 'certificate'));
    if (subject.category === 'work_accident') steps.push(step('accident_report', 'filing', at('start', 1, 'business'), 'occupational_health', true, 'accident_report'));
    if (subject.benefitFrom !== null) {
      steps.push(step('benefit_request', 'communication', at('benefit_from', 0), 'hr', true, 'benefit'));
      steps.push(step('benefit_decision', 'decision', NONE, 'hr', true, 'benefit'));
    }
  }
  if (subject.category === 'parental') steps.push(step('parental_evidence', 'document', at('recorded', 0), 'hr', false, 'parental'));
  if (subject.category === VACATION_CATEGORY) {
    steps.push(step('vacation_notice', 'document', at('start', -30), 'hr', false, 'vacation_notice'));
    steps.push(step('vacation_payment', 'payment', at('start', -2, 'calendar', 'previous_business_day'), 'payroll', false, 'vacation_payment'));
    steps.push(step('vacation_receipt', 'document', at('start', -2, 'calendar', 'previous_business_day'), 'payroll', false, 'vacation_payment'));
  }
  if (subject.category === 'disciplinary_suspension') steps.push(step('suspension_notice', 'document', at('start', 0), 'hr', false, 'suspension'));
  if (subject.returnExamRequired) steps.push(step('return_exam', 'exam', at('return', 0), 'occupational_health', true, 'return_exam'));
  if (subject.reportable) steps.push(step('leave_filing', 'filing', NONE, 'obligations', SICKNESS_CATEGORIES.includes(subject.category), 'leave_filing'));
  return steps;
}

const formalities: FormalitiesPort = {
  formalities(subject) {
    if (subject.kind === 'collective_absence') {
      return [
        step('collective_authority_notice', 'communication', at('start', -15), 'hr', false, 'collective'),
        step('collective_union_notice', 'communication', at('start', -15), 'hr', false, 'collective'),
        step('collective_posting', 'communication', at('start', -15), 'hr', false, 'collective'),
      ];
    }
    return absenceSteps(subject);
  },
};

/** The Brazilian Formalities; the filing has no due rule until the S-2230 deadlines are confirmed. */
export const brFormalities = implementPort(br, formalitiesPort, formalities, {
  level: 'partial',
  notes: ['huvela.pack.br.time_off.formalities.notes.filing_deadlines_unverified'],
});
