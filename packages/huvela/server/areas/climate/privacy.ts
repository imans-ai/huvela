/**
 * Processing Registry declarations of the `climate` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as surveys } from './surveys/privacy';
import { privacy as rounds } from './rounds/privacy';
import { privacy as journeys } from './journeys/privacy';
import { privacy as results } from './results/privacy';
import { privacy as comments } from './comments/privacy';
import { privacy as plans } from './plans/privacy';

export const privacy = [
  ...surveys,
  ...rounds,
  ...journeys,
  ...results,
  ...comments,
  ...plans,
] as const;
