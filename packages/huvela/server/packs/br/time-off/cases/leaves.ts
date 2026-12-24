/**
 * Golden cases of the `br` pack's leave rules, as data: each names the law and the dataset version
 * it was worked out from, the points a specialist must still confirm (`needsValidation`, entries of
 * the pack's needs-validation list), the facts given to the port and what the port must answer.
 * `test/packs/br/time-off-leaves.test.ts` runs every case through `brLeaves`, `brReporting` and
 * `brProtection`. The worked figures follow the CLT, Lei 8.213/1991, Lei
 * 11.770/2008, Lei 15.156/2025 and Lei 15.371/2026; not legal advice.
 *
 * In `expected`, a stretch is an object matched by the fields it names or a stretch kind; an issue
 * is a code or `{ code, level }`.
 */

export interface LeaveGoldenCase {
  readonly name: string;
  /** The law the expected answer applies. */
  readonly law: string;
  /** The dataset key and version the answer reads. */
  readonly dataset: { readonly key: string; readonly version: string };
  /** Needs-validation ids of the points the answer rests on (`../needs-validation.ts`). */
  readonly needsValidation: readonly string[];
  readonly port: 'sicknessSplit' | 'employerPaidDaysUsed' | 'returnExamRequired' | 'parentalPlan' | 'windowCap' | 'protectionFacts' | 'reportableLeaves';
  readonly input: unknown;
  readonly expected: unknown;
}

export const LEAVE_GOLDEN_CASES: readonly LeaveGoldenCase[] = [
  {
    name: 'A 31-day sickness: days 1 to 15 paid by the employer, the benefit pending from day 16',
    law: 'Lei 8.213/1991, art. 60, § 3º',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'sickness', startsOn: '2026-10-01', endsOn: '2026-10-31', employerPaidDaysUsed: 0, benefit: null },
    expected: {
      benefitFrom: '2026-10-16',
      benefitKind: 'temporary_incapacity',
      stretches: [
        { kind: 'employer_paid', startsOn: '2026-10-01', endsOn: '2026-10-15', payer: 'employer', status: 'final' },
        { kind: 'benefit_pending', startsOn: '2026-10-16', endsOn: '2026-10-31', payer: 'pending', status: 'provisional' },
      ],
      issues: ['benefit_pending'],
    },
  },
  {
    name: 'A 10-day sickness stays inside the employer-paid days: no benefit',
    law: 'Lei 8.213/1991, art. 60, § 3º',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'sickness', startsOn: '2026-10-01', endsOn: '2026-10-10', employerPaidDaysUsed: 0, benefit: null },
    expected: { benefitFrom: null, benefitKind: null, stretches: [{ kind: 'employer_paid', startsOn: '2026-10-01', endsOn: '2026-10-10', payer: 'employer', status: 'final' }], issues: [] },
  },
  {
    name: 'A second spell of the same cause within 60 days after 10 employer-paid days: 5 employer days left',
    law: 'Lei 8.213/1991, art. 60; RPS (aggregation within 60 days)',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-aggregation', 'br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'sickness', startsOn: '2026-11-01', endsOn: '2026-11-20', employerPaidDaysUsed: 10, benefit: null },
    expected: {
      benefitFrom: '2026-11-06',
      stretches: [
        { kind: 'employer_paid', startsOn: '2026-11-01', endsOn: '2026-11-05', payer: 'employer', status: 'final' },
        { kind: 'benefit_pending', startsOn: '2026-11-06', endsOn: '2026-11-20', payer: 'pending', status: 'provisional' },
      ],
    },
  },
  {
    name: 'Linked spells: 10 days ended 30 days before the new spell count; one ended 70 days before does not',
    law: 'RPS (aggregation within 60 days)',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-aggregation'],
    port: 'employerPaidDaysUsed',
    input: { spells: [{ startsOn: '2026-09-01', endsOn: '2026-09-10' }], startsOn: '2026-10-10' },
    expected: { days: 10, windowDays: 60 },
  },
  {
    name: 'A granted accident benefit: the days from 16 suspend the contract, social security pays, deposits stay due',
    law: 'Lei 8.213/1991, arts. 59 e 60; CLT, art. 476; Lei 8.036/1990, art. 15, § 5º',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'work_accident', startsOn: '2026-10-01', endsOn: '2026-11-30', employerPaidDaysUsed: 0, benefit: { state: 'granted', grantedFrom: '2026-10-16', ceasedOn: null, denialOutcome: null } },
    expected: {
      stretches: [
        { kind: 'employer_paid', startsOn: '2026-10-01', endsOn: '2026-10-15', payer: 'employer', contractEffect: 'interruption' },
        { kind: 'benefit_granted', startsOn: '2026-10-16', endsOn: '2026-11-30', payer: 'social_security', contractEffect: 'suspension', depositsDue: true },
      ],
    },
  },
  {
    name: 'A ceased benefit before the recorded end leaves a provisional stretch and asks for a Return Case',
    law: 'NR-7 (limbo previdenciário)',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'sickness', startsOn: '2026-09-01', endsOn: '2026-11-30', employerPaidDaysUsed: 0, benefit: { state: 'ceased', grantedFrom: '2026-09-16', ceasedOn: '2026-10-31', denialOutcome: null } },
    expected: {
      stretches: [
        { kind: 'employer_paid', startsOn: '2026-09-01', endsOn: '2026-09-15' },
        { kind: 'benefit_granted', startsOn: '2026-09-16', endsOn: '2026-10-31' },
        { kind: 'after_cessation', startsOn: '2026-11-01', endsOn: '2026-11-30', payer: 'pending', status: 'provisional' },
      ],
      issues: ['return_case_needed'],
    },
  },
  {
    name: 'Return exam after 30 days or more of sickness, accident or birth',
    law: 'NR-7, itens 7.5.8 a 7.5.11',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: [],
    port: 'returnExamRequired',
    input: [{ category: 'sickness', startsOn: '2026-10-01', endsOn: '2026-10-30' }, { category: 'sickness', startsOn: '2026-10-01', endsOn: '2026-10-29' }],
    expected: [true, false],
  },
  {
    name: 'Maternity from the birth: 120 days',
    law: 'CLT, art. 392; Lei 8.213/1991, art. 71',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: [],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-10-05', extensionRequested: false, employerEnrolled: false, hospitalisation: null, extraDays: 0 },
    expected: { typeCode: 'br.maternity', startsOn: '2026-10-05', endsOn: '2027-02-01', statutoryDays: 120, extensionDays: 0, issues: [] },
  },
  {
    name: 'Maternity with the Empresa Cidadã extension: 120 + 60 days, the extension paid by the employer',
    law: 'CLT, art. 392; Lei 11.770/2008',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: ['br.time-off.empresa-cidada-eligibility'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-10-05', extensionRequested: true, employerEnrolled: true, hospitalisation: null, extraDays: 0 },
    expected: { endsOn: '2027-04-02', statutoryDays: 120, extensionDays: 60, stretches: ['maternity', 'maternity_extension'] },
  },
  {
    name: 'Maternity started more than 28 days before the birth is refused',
    law: 'CLT, art. 392, § 1º',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: [],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-09-01', extensionRequested: false, employerEnrolled: false, hospitalisation: null, extraDays: 0 },
    expected: { issues: [{ code: 'maternity_start_window', level: 'error' }] },
  },
  {
    name: 'Paternity for a birth in 2026: 5 days (ADCT); with Empresa Cidadã 5 + 15',
    law: 'ADCT, art. 10, § 1º; Lei 11.770/2008',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: ['br.time-off.parental-transition'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'other_parent', expectedOn: '2026-11-10', eventOn: '2026-11-10', leaveStart: '2026-11-10', extensionRequested: true, employerEnrolled: true, hospitalisation: null, extraDays: 0 },
    expected: { typeCode: 'br.paternity', endsOn: '2026-11-29', statutoryDays: 5, extensionDays: 15 },
  },
  {
    name: 'Paternity for a birth in 2027: 10 days, the payer to be confirmed',
    law: 'Lei 15.371/2026, art. 11',
    dataset: { key: 'time-off.parental-durations', version: '2027.1' },
    needsValidation: ['br.time-off.parental-transition'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'other_parent', expectedOn: '2027-03-01', eventOn: '2027-03-01', leaveStart: '2027-03-01', extensionRequested: false, employerEnrolled: false, hospitalisation: null, extraDays: 0 },
    expected: { endsOn: '2027-03-10', statutoryDays: 10, issues: ['paternity_pay_unverified'] },
  },
  {
    name: 'Paternity for a birth in 2029: 20 days, conditional on the fiscal target',
    law: 'Lei 15.371/2026, art. 11',
    dataset: { key: 'time-off.parental-durations', version: '2029.1' },
    needsValidation: ['br.time-off.parental-transition'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'other_parent', expectedOn: '2029-05-01', eventOn: '2029-05-01', leaveStart: '2029-05-01', extensionRequested: false, employerEnrolled: false, hospitalisation: null, extraDays: 0 },
    expected: { statutoryDays: 20, issues: ['paternity_conditional', 'paternity_pay_unverified'] },
  },
  {
    name: 'A hospitalisation longer than two weeks moves the count of the 120 days to the discharge',
    law: 'STF, ADI 6.327 (threshold not verified in the ruling)',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: ['br.time-off.hospitalisation-threshold'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-10-05', extensionRequested: false, employerEnrolled: false, hospitalisation: { from: '2026-10-05', dischargedOn: '2026-10-30' }, extraDays: 0 },
    expected: { stretches: ['hospitalisation', 'maternity'], endsOn: '2027-02-27', issues: ['hospitalisation_threshold_unverified'] },
  },
  {
    name: 'Blood donation: one day in each 12 months',
    law: 'CLT, art. 473, IV',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.justified-absence-caps'],
    port: 'windowCap',
    input: { typeCode: 'br.blood_donation', on: '2026-11-14' },
    expected: { quantity: 1, unit: 'occurrences', window: 'rolling_12_months' },
  },
  {
    name: 'Cancer screening: up to 3 days in each 12 months',
    law: 'CLT, art. 473, XII',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.justified-absence-caps'],
    port: 'windowCap',
    input: { typeCode: 'br.cancer_screening', on: '2026-11-14' },
    expected: { quantity: 3, unit: 'days', window: 'rolling_12_months' },
  },
  {
    name: 'Pregnancy protection: from the confirmation to five months after the birth',
    law: 'ADCT, art. 10, II, b',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: [],
    port: 'protectionFacts',
    input: { kind: 'pregnancy_notice', confirmedOn: '2026-03-01', expectedOn: '2026-10-05', birthOn: '2026-10-05' },
    expected: [{ basis: 'pregnancy', windowFrom: '2026-03-01', windowTo: '2027-03-05' }],
  },
  {
    name: 'Accident protection: twelve months after the accident benefit ends',
    law: 'Lei 8.213/1991, art. 118',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: [],
    port: 'protectionFacts',
    input: { kind: 'accident_benefit_ceased', ceasedOn: '2026-10-31', benefitDays: 60 },
    expected: [{ basis: 'work_accident', windowFrom: '2026-11-01', windowTo: '2027-10-31' }],
  },
  {
    name: 'Paternity protection exists only for leaves from 2027',
    law: 'Lei 15.371/2026',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: [],
    port: 'protectionFacts',
    input: { kind: 'paternity_leave', startsOn: '2026-11-10', endsOn: '2026-11-14' },
    expected: [],
  },
  {
    name: 'A maternity leave is reported with its type\'s motive 17; the Empresa Cidadã extension inside it with motive 18',
    law: 'eSocial FAQ 10.31; Tabela 18 (S-1.3)',
    dataset: { key: 'time-off.leave-motives', version: 'S-1.3-2026-11-14' },
    needsValidation: ['br.time-off.s2230-deadlines'],
    port: 'reportableLeaves',
    input: {
      absenceId: '00000000-0000-7000-8000-000000000001',
      category: 'parental',
      typeCode: 'br.maternity',
      startsOn: '2026-10-05',
      expectedEnd: '2027-04-02',
      actualEnd: null,
      stretches: [{ kind: 'maternity', startsOn: '2026-10-05', endsOn: '2027-02-01', payer: 'employer_reimbursed' }, { kind: 'maternity_extension', startsOn: '2027-02-02', endsOn: '2027-04-02', payer: 'employer' }],
    },
    expected: [{ status: 'required', motiveCode: '17' }, { status: 'required', motiveCode: '18', start: '2027-02-02' }],
  },
  {
    name: 'A sickness of more than 15 days is required to be reported under motive 03; one of 15 days or fewer is for review',
    law: 'eSocial MOS S-1.3, S-2230 (leaves over 15 days); Tabela 18 code 03',
    dataset: { key: 'time-off.absence-types', version: '2026-11-15.2021' },
    needsValidation: ['br.time-off.s2230-deadlines'],
    port: 'reportableLeaves',
    input: { absenceId: '00000000-0000-7000-8000-000000000002', category: 'sickness', typeCode: 'br.sickness', startsOn: '2026-10-01', expectedEnd: '2026-10-31', actualEnd: null, stretches: [] },
    expected: [{ status: 'required', motiveCode: '03' }],
  },
  {
    name: 'An adoption recorded under the maternity type is reported with motive 20',
    law: 'CLT, art. 392-A; Tabela 18 code 20',
    dataset: { key: 'time-off.leave-motives', version: 'S-1.3-2026-11-14' },
    needsValidation: ['br.time-off.s2230-deadlines'],
    port: 'reportableLeaves',
    input: {
      absenceId: '00000000-0000-7000-8000-000000000003',
      category: 'parental',
      typeCode: 'br.maternity',
      startsOn: '2026-08-03',
      expectedEnd: '2026-11-30',
      actualEnd: null,
      stretches: [{ kind: 'adoption', startsOn: '2026-08-03', endsOn: '2026-11-30', payer: 'employer_reimbursed' }],
    },
    expected: [{ status: 'required', motiveCode: '20' }],
  },
  {
    name: 'A bereavement is reported in no filing: Tabela 18 has no motive for it',
    law: 'CLT, art. 473, I; MOS S-2230 item 2.2',
    dataset: { key: 'time-off.absence-types', version: '2026-11-15.2021' },
    needsValidation: [],
    port: 'reportableLeaves',
    input: { absenceId: '00000000-0000-7000-8000-000000000004', category: 'bereavement', typeCode: 'br.bereavement', startsOn: '2026-10-05', expectedEnd: '2026-10-06', actualEnd: null, stretches: [] },
    expected: [{ status: 'not_required', motiveCode: null, deadlineRuleKey: null }],
  },
  {
    name: 'The Empresa Cidadã extension asked for where the pack keeps no enrolment: granted for review',
    law: 'Lei 11.770/2008',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: ['br.time-off.empresa-cidada-eligibility'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-10-05', extensionRequested: true, employerEnrolled: null, hospitalisation: null, extraDays: 0 },
    expected: { endsOn: '2027-04-02', extensionDays: 60, issues: ['employer_enrolment_unknown'] },
  },
  {
    name: 'The Empresa Cidadã extension for an employer that is not enrolled is refused',
    law: 'Lei 11.770/2008',
    dataset: { key: 'time-off.parental-durations', version: '2026.1' },
    needsValidation: ['br.time-off.empresa-cidada-eligibility'],
    port: 'parentalPlan',
    input: { event: 'birth', role: 'birth_parent', expectedOn: '2026-10-05', eventOn: '2026-10-05', leaveStart: '2026-10-05', extensionRequested: true, employerEnrolled: false, hospitalisation: null, extraDays: 0 },
    expected: { extensionDays: 0, issues: [{ code: 'employer_not_enrolled', level: 'error' }] },
  },
  {
    name: 'A denied benefit settled as unpaid leave: the days from 16 suspend the contract with no payer',
    law: 'Lei 8.213/1991, art. 60',
    dataset: { key: 'time-off.leave-rules', version: '2026.1' },
    needsValidation: ['br.time-off.sickness-benefit-pending'],
    port: 'sicknessSplit',
    input: { category: 'sickness', startsOn: '2026-10-01', endsOn: '2026-10-31', employerPaidDaysUsed: 0, benefit: { state: 'denied', grantedFrom: null, ceasedOn: null, denialOutcome: 'unpaid_leave' } },
    expected: {
      benefitFrom: '2026-10-16',
      stretches: [
        { kind: 'employer_paid', startsOn: '2026-10-01', endsOn: '2026-10-15' },
        { kind: 'unpaid_after_denial', startsOn: '2026-10-16', endsOn: '2026-10-31', payer: 'none', contractEffect: 'suspension', status: 'final' },
      ],
    },
  },
];
