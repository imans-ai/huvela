/**
 * Processing Registry declarations of the `career` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as profile } from './profile/privacy';
import { privacy as opportunities } from './opportunities/privacy';
import { privacy as eligibility } from './eligibility/privacy';
import { privacy as promotions } from './promotions/privacy';
import { privacy as conversations } from './conversations/privacy';

export const privacy = [
  ...profile,
  ...opportunities,
  ...eligibility,
  ...promotions,
  ...conversations,
] as const;
