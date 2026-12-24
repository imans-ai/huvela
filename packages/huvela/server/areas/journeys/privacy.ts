/**
 * Processing Registry declarations of the `journeys` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as engine } from './engine/privacy';
import { privacy as hiring } from './hiring/privacy';
import { privacy as onboarding } from './onboarding/privacy';
import { privacy as offboarding } from './offboarding/privacy';
import { privacy as moves } from './moves/privacy';
import { privacy as alumni } from './alumni/privacy';

export const privacy = [
  ...engine,
  ...hiring,
  ...onboarding,
  ...offboarding,
  ...moves,
  ...alumni,
] as const;
