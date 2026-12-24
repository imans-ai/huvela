/**
 * The Brazil Country Pack's implementation of the `occupationalHealth.exams` port.
 */
import { examRules } from '../../../areas/occupational-health/ports';
import { implementPort } from '../../../kernel/country/ports';
import { br } from '../pack';

// NR-7. An unknown exposure or risk grade
// is not evidence of absence or eligibility for dispensation.
export const brExamRules = implementPort(br, examRules, {
  admissionRequired: kind => kind === 'employee',
  ceiling: (exposed, exemption) => exemption ? 24 : exposed === null ? null : exposed ? 12 : 24,
  terminationDays: 10,
  terminationExempt: (grade, days) => days >= 0 && (grade === 1 || grade === 2 ? days < 135 : (grade === 3 || grade === 4) && days < 90),
  conclusions: { apto: 'fit', inapto: 'unfit' },
  purposeCodes: { admission: 0, periodic: 1, return: 2, risk_change: 3, point_monitoring: 4, termination: 9 },
});
