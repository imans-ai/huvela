/**
 * Processing Registry declarations of the `assets` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as equipment } from './equipment/privacy';
import { privacy as workAccess } from './work-access/privacy';

export const privacy = [
  ...equipment,
  ...workAccess,
] as const;
