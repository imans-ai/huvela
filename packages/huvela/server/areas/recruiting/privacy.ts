/**
 * Processing Registry declarations of the `recruiting` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as requisitions } from './requisitions/privacy';
import { privacy as openings } from './openings/privacy';
import { privacy as intake } from './intake/privacy';
import { privacy as talent } from './talent/privacy';
import { privacy as candidacies } from './candidacies/privacy';
import { privacy as offers } from './offers/privacy';

export const privacy = [
  ...requisitions,
  ...openings,
  ...intake,
  ...talent,
  ...candidacies,
  ...offers,
] as const;
