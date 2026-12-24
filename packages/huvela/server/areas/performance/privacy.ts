/**
 * Processing Registry declarations of the `performance` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as templates } from './templates/privacy';
import { privacy as reviews } from './reviews/privacy';
import { privacy as calibration } from './calibration/privacy';
import { privacy as feedback } from './feedback/privacy';
import { privacy as meetings } from './meetings/privacy';
import { privacy as development } from './development/privacy';

export const privacy = [
  ...templates,
  ...reviews,
  ...calibration,
  ...feedback,
  ...meetings,
  ...development,
] as const;
