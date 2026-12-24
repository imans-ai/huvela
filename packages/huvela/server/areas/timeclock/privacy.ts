/**
 * Processing Registry declarations of the `timeclock` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as recorders } from './recorders/privacy';
import { privacy as journal } from './journal/privacy';
import { privacy as files } from './files/privacy';
import { privacy as capture } from './capture/privacy';

export const privacy = [
  ...recorders,
  ...journal,
  ...files,
  ...capture,
] as const;
