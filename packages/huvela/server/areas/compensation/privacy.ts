/**
 * Processing Registry declarations of the `compensation` area: every operation group's part, in
 * group order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as structures } from './structures/privacy';
import { privacy as reviews } from './reviews/privacy';
import { privacy as variable } from './variable/privacy';
import { privacy as rewards } from './rewards/privacy';
import { privacy as equity } from './equity/privacy';
import { privacy as cost } from './cost/privacy';

export const privacy = [
  ...structures,
  ...reviews,
  ...variable,
  ...rewards,
  ...equity,
  ...cost,
] as const;
