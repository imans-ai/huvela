/**
 * Processing Registry declarations of the `payroll` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as runs } from './runs/privacy';
import { privacy as inputs } from './inputs/privacy';
import { privacy as findings } from './findings/privacy';
import { privacy as handoff } from './handoff/privacy';
import { privacy as results } from './results/privacy';
import { privacy as statements } from './statements/privacy';
import { privacy as lateInputs } from './late-inputs/privacy';

export const privacy = [
  ...runs,
  ...inputs,
  ...findings,
  ...handoff,
  ...results,
  ...statements,
  ...lateInputs,
] as const;
