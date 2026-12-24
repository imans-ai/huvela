/**
 * The `br` Country Pack's Statutory Dataset `payroll.payment-deadlines`: the legal payment deadline
 * of each Run Kind that has one, which the `payroll.calendar` port reads.
 *
 * - `regular`: the monthly salary by the fifth business day of the following month, Saturday
 *   counting as a business day (CLT, art. 459, § 1º). Counted on the `labour` day kind
 *   (needs-validation: br.payroll.fifth-business-day).
 * - `thirteenth_first`: the first instalment of the 13th salary by 30 November; `thirteenth_second`:
 *   the second by 20 December (Lei 4.749/1965, arts. 1º and 2º).
 * - `vacation`: the vacation pay (and the cash allowance) by two days before the vacation starts
 *   (CLT, art. 145).
 * - `termination`: termination pay and documents within ten calendar days of the end of the
 *   contract (CLT, art. 477, § 6º).
 *
 * **Incomplete.** None of the sources says whether the 13th, vacation and termination deadlines
 * move when they fall on a non-business day, or which way: those entries leave the day kind and
 * the shift empty (needs-validation: br.payroll.non-business-day-shift), and the port answers that
 * the deadline is unconfirmed instead of computing a date. Run Kinds without a statutory deadline
 * (advance, profit sharing, supplementary) are not listed. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { PaymentDeadlinesContent } from '../domain/deadlines';

const SHIFT = 'br.payroll.non-business-day-shift';

const CONTENT: PaymentDeadlinesContent = {
  deadlines: [
    {
      runKind: 'regular',
      anchor: 'period_end',
      rule: { kind: 'relative', amount: 5, unit: 'business_days', direction: 'after', dayKind: 'labour', shift: 'none' },
      source: 'CLT (Decreto-Lei 5.452/1943), art. 459, § 1º',
      unconfirmed: [],
      needsValidation: ['br.payroll.fifth-business-day'],
    },
    {
      runKind: 'thirteenth_first',
      anchor: 'year_start',
      rule: { kind: 'day_of_month', day: 30, months: 10, dayKind: null, shift: null },
      source: 'Lei 4.749/1965, art. 2º',
      unconfirmed: ['dayKind', 'shift'],
      needsValidation: [SHIFT],
    },
    {
      runKind: 'thirteenth_second',
      anchor: 'year_start',
      rule: { kind: 'day_of_month', day: 20, months: 11, dayKind: null, shift: null },
      source: 'Lei 4.749/1965, art. 1º',
      unconfirmed: ['dayKind', 'shift'],
      needsValidation: [SHIFT],
    },
    {
      runKind: 'vacation',
      anchor: 'vacation_start',
      rule: { kind: 'relative', amount: 2, unit: 'calendar_days', direction: 'before', dayKind: null, shift: null },
      source: 'CLT (Decreto-Lei 5.452/1943), art. 145',
      unconfirmed: ['dayKind', 'shift'],
      needsValidation: [SHIFT],
    },
    {
      runKind: 'termination',
      anchor: 'contract_end',
      rule: { kind: 'relative', amount: 10, unit: 'calendar_days', direction: 'after', dayKind: null, shift: null },
      source: 'CLT (Decreto-Lei 5.452/1943), art. 477, § 6º',
      unconfirmed: ['dayKind', 'shift'],
      needsValidation: [SHIFT],
    },
  ],
};

export const brPaymentDeadlines = defineStatutoryDataset<PaymentDeadlinesContent>(br, {
  key: 'payroll.payment-deadlines',
  labelKey: 'huvela.pack.br.payroll.datasets.payment_deadlines',
  versions: [
    {
      // needs-validation: br.payroll.deadline-history
      version: '2026.1',
      validFrom: '2017-11-11',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'CLT (Decreto-Lei 5.452/1943), texto compilado, arts. 145, 459 e 477', url: 'https://www.planalto.gov.br/ccivil_03/decreto-lei/del5452compilado.htm' },
        { title: 'Lei 4.749/1965, arts. 1º e 2º (gratificação natalina)', url: 'https://www.planalto.gov.br/ccivil_03/leis/l4749.htm' },
      ],
      incomplete: 'huvela.pack.br.payroll.datasets.payment_deadlines_incomplete',
      hash: 'sha256:178638300980b734533592f8f5b053baf1dcdb0ae71ca076b87aa11216e47698',
      content: CONTENT,
    },
  ],
});
