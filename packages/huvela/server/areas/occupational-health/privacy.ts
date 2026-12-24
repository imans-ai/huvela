/**
 * Processing Registry declarations of the `occupational-health` area: every operation group's part,
 * in group order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as exams } from './exams/privacy';
import { privacy as fitness } from './fitness/privacy';
import { privacy as adaptation } from './adaptation/privacy';
import { privacy as quota } from './quota/privacy';
import { privacy as custody } from './custody/privacy';

export const privacy = [
  ...exams,
  ...fitness,
  ...adaptation,
  ...quota,
  ...custody,
] as const;
