/**
 * The `br` pack's needs-validation entries for the payroll deadline dataset, part of the pack's
 * list (`./needs-validation.ts`). Nothing here is legal advice.
 */
import type { NeedsValidation } from '../needs-validation';

export const BR_PAYROLL_NEEDS_VALIDATION: readonly NeedsValidation[] = [
  {
    id: 'br.payroll.fifth-business-day',
    point: 'The payment deadline of the monthly salary: the fifth business day counting Saturday.',
    reading: 'The deadline is the fifth business day after the last day of the Pay Period on the labour day kind: Monday to Saturday, closed by national, state and municipal holidays and by the days the employer observes.',
    source: 'CLT, art. 459, § 1º; Saturday counts as a business day for this deadline.',
    confirm: 'Which holidays push the deadline (municipal ones, the employer\'s own days off), and whether a collective agreement may set an earlier date that the run should use instead.',
  },
  {
    id: 'br.payroll.non-business-day-shift',
    point: 'The deadlines of the 13th instalments, vacation pay and termination pay when they fall on a non-business day.',
    reading: 'Left open: the dataset gives the day (30 November, 20 December, two days before the vacation, ten calendar days after the end of the contract) and no day kind or shift, so the port reports the deadline as unconfirmed and computes no date.',
    source: 'Lei 4.749/1965, arts. 1º and 2º; CLT, arts. 145 and 477, § 6º. None of them says how a non-business day is treated.',
    confirm: 'For each of the four deadlines, whether a Saturday, Sunday or holiday moves it earlier, later or not at all, and which days count (labour or banking), so the entries can be completed in a new version.',
  },
  {
    id: 'br.payroll.deadline-history',
    point: 'The dates the payment deadline rules apply from.',
    reading: 'The version applies from 2017-11-11, the date the Reforma Trabalhista (Lei 13.467/2017) took effect, which gave art. 477, § 6º the single ten-day term; a fact date before it answers that no version is in force.',
    source: 'Lei 13.467/2017 (the CLT changes of the reform took effect on 2017-11-11); CLT, art. 477, § 6º.',
    confirm: 'That art. 477, § 6º took its current wording from Lei 13.467/2017, and whether earlier versions of the deadlines (the former termination terms) should be published for runs before 2017-11-11.',
  },
];
