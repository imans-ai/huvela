/**
 * Processing Registry declarations of the `services` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as requests } from './requests/privacy';
import { privacy as desk } from './desk/privacy';
import { privacy as knowledge } from './knowledge/privacy';
import { privacy as appointments } from './appointments/privacy';

export const privacy = [
  ...requests,
  ...desk,
  ...knowledge,
  ...appointments,
] as const;
