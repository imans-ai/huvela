/**
 * Processing Registry declarations of the `obligations` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as register } from './register/privacy';
import { privacy as definitions } from './definitions/privacy';
import { privacy as filings } from './filings/privacy';
import { privacy as responses } from './responses/privacy';

export const privacy = [
  ...register,
  ...definitions,
  ...filings,
  ...responses,
] as const;
