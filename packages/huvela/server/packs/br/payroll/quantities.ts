import { type PayrollQuantitiesPort, payrollQuantitiesPort } from '../../../areas/payroll/ports';
import { implementPort } from '../../../kernel/country/ports';
import { LocalDate } from '../../../kernel/time';
import { br } from '../pack';

// Lei 4.090; Decreto 57.155.
// The caller supplies effective service/absence intervals, not a medical reason or an average.
const twelfths: PayrollQuantitiesPort['twelfths'] = ({ year, asOf, service, excluded }) => {
  const months: number[] = [];
  for (let month = 1; month <= 12; month += 1) {
    const start = LocalDate.of(year, month, 1);
    const end = LocalDate.addMonths(start, 1);
    let days = 0;
    for (let date = start; date < end && date <= asOf; date = LocalDate.addDays(date, 1)) {
      if (service.some(span => span.from <= date && date <= span.to)
        && !excluded.some(span => span.from <= date && date <= span.to)) days += 1;
    }
    if (days >= 15) months.push(month);
  }
  return { twelfths: months.length, months };
};

const quantities: PayrollQuantitiesPort = {
  twelfths,
  // CLT arts. 143, 145. The date is unshifted; the statutory calendar may require review.
  vacationInputs: grant => ({ ...grant, payBy: LocalDate.addDays(grant.startsOn, -2) }),
  terminationInputs(notice) {
    const { projectedEnd, terminationDate, modality } = notice;
    const service = [...notice.service];
    if (projectedEnd > terminationDate) service.push({ from: LocalDate.addDays(terminationDate, 1), to: projectedEnd });
    const counted = twelfths({ year: LocalDate.parts(projectedEnd).year, asOf: projectedEnd, service, excluded: notice.excluded });
    // CLT arts. 477, 484-A, 487; Lei 8.036. The indicator is for processor confirmation.
    // The duty's anchor with projected notice and the set-off cap need specialist validation.
    const fine: Readonly<Record<string, 0 | 20 | 40>> = {
      dismissal_without_cause: 40, mutual_agreement: 20, resignation: 0, dismissal_for_cause: 0, fixed_term_end: 0, death: 0,
    };
    return {
      ...notice,
      payBy: LocalDate.addDays(terminationDate, 10),
      thirteenthTwelfths: modality === 'dismissal_for_cause' || service.length === 0 ? null : counted.twelfths,
      fgtsFinePercent: fine[modality] ?? null,
      status: 'needs_review',
    };
  },
};

export const brPayrollQuantities = implementPort(br, payrollQuantitiesPort, quantities);
