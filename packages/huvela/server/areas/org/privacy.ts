/**
 * Processing Registry declarations of the `org` area: every operation group's part, in group order.
 * Read by the composition root. A group with no such part is not listed.
 */
import { privacy as structure } from './structure/privacy';
import { privacy as positions } from './positions/privacy';

export const privacy = [
  ...structure,
  ...positions,
] as const;
