/**
 * Processing Registry declarations of the `insights` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as explorer } from './explorer/privacy';
import { privacy as deliveries } from './deliveries/privacy';
import { privacy as alerts } from './alerts/privacy';
import { privacy as plans } from './plans/privacy';

export const privacy = [
  ...explorer,
  ...deliveries,
  ...alerts,
  ...plans,
] as const;
