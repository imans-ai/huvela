/**
 * The `generic` Country Pack's implementation of the `worktime.arrangements` port, registered from
 * the `worktime` area's `arrangements` composition part. It knows no law, so it blocks nothing: it
 * warns about a Control Mode other than `punch` without a basis and about a schedule an hour or
 * more away from the contracted weekly hours.
 */
import { implementPort } from '../../../kernel/country/ports';
import { type ArrangementCheck, type ArrangementFinding, arrangementsPort } from '../../../areas/worktime/ports';
import { generic } from '../pack';

const HOUR = 3600;

export function validateGenericArrangement(check: ArrangementCheck): ArrangementFinding[] {
  const out: ArrangementFinding[] = [];
  if (check.controlMode !== 'punch' && !check.controlBasis) out.push({ code: 'control_basis_missing', severity: 'warn', field: ['controlBasis'] });
  const contracted = check.contract.weeklySeconds;
  const scheduled = check.schedule.weeklySeconds;
  if (contracted !== null && scheduled !== null && Math.abs(contracted - scheduled) >= HOUR) {
    out.push({ code: 'contract_mismatch', severity: 'warn', field: ['scheduleId'], params: { schedule: scheduled, contract: contracted } });
  }
  return out;
}

export const genericArrangements = implementPort(generic, arrangementsPort, {
  parameters: [],
  validateArrangement: validateGenericArrangement,
});
