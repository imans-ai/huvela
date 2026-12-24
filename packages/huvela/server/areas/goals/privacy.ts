/**
 * Processing Registry declarations of the `goals` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as plans } from './plans/privacy';
import { privacy as updates } from './updates/privacy';
import { privacy as indicators } from './indicators/privacy';
import { privacy as alignment } from './alignment/privacy';
import { privacy as closing } from './closing/privacy';
import { privacy as rituals } from './rituals/privacy';

export const privacy = [
  ...plans,
  ...updates,
  ...indicators,
  ...alignment,
  ...closing,
  ...rituals,
] as const;
