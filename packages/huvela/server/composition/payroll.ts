/**
 * Composition registration of the `payroll` area: runs every operation group's registration
 * (`./payroll/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as runs } from './payroll/runs';
import { register as inputs } from './payroll/inputs';
import { register as findings } from './payroll/findings';
import { register as handoff } from './payroll/handoff';
import { register as results } from './payroll/results';
import { register as statements } from './payroll/statements';
import { register as lateInputs } from './payroll/late-inputs';

const parts = [
  runs,
  inputs,
  findings,
  handoff,
  results,
  statements,
  lateInputs,
] as const;

export function register(): void {
  for (const part of parts) part();
}
