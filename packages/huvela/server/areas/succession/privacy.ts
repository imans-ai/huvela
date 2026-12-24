/**
 * Processing Registry declarations of the `succession` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as plans } from './plans/privacy';
import { privacy as nominations } from './nominations/privacy';
import { privacy as pools } from './pools/privacy';
import { privacy as judgements } from './judgements/privacy';
import { privacy as reviews } from './reviews/privacy';

export const privacy = [
  ...plans,
  ...nominations,
  ...pools,
  ...judgements,
  ...reviews,
] as const;
