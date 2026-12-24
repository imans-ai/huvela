/**
 * Processing Registry declarations of the `worktime` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as arrangements } from './arrangements/privacy';
import { privacy as rosters } from './rosters/privacy';
import { privacy as treatment } from './treatment/privacy';
import { privacy as results } from './results/privacy';
import { privacy as bank } from './bank/privacy';
import { privacy as closing } from './closing/privacy';
import { privacy as handoff } from './handoff/privacy';
import { privacy as registration } from './registration/privacy';

export const privacy = [
  ...arrangements,
  ...rosters,
  ...treatment,
  ...results,
  ...bank,
  ...closing,
  ...handoff,
  ...registration,
] as const;
