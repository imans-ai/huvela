/**
 * Processing Registry declarations of the `learning` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as catalogue } from './catalogue/privacy';
import { privacy as delivery } from './delivery/privacy';
import { privacy as records } from './records/privacy';
import { privacy as certifications } from './certifications/privacy';
import { privacy as compliance } from './compliance/privacy';
import { privacy as paths } from './paths/privacy';
import { privacy as effectiveness } from './effectiveness/privacy';
import { privacy as mentoring } from './mentoring/privacy';

export const privacy = [
  ...catalogue,
  ...delivery,
  ...records,
  ...certifications,
  ...compliance,
  ...paths,
  ...effectiveness,
  ...mentoring,
] as const;
