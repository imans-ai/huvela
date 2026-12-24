/**
 * Processing Registry declarations of the `time-off` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as types } from './types/privacy';
import { privacy as absences } from './absences/privacy';
import { privacy as entitlements } from './entitlements/privacy';
import { privacy as requests } from './requests/privacy';
import { privacy as programming } from './programming/privacy';
import { privacy as leaves } from './leaves/privacy';
import { privacy as formalities } from './formalities/privacy';

export const privacy = [
  ...types,
  ...absences,
  ...entitlements,
  ...requests,
  ...programming,
  ...leaves,
  ...formalities,
] as const;
