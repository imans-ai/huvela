/**
 * Processing Registry declarations of the `safety` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as exposure } from './exposure/privacy';
import { privacy as authorizations } from './authorizations/privacy';
import { privacy as equipment } from './equipment/privacy';
import { privacy as occurrences } from './occurrences/privacy';
import { privacy as actions } from './actions/privacy';
import { privacy as committee } from './committee/privacy';
import { privacy as programmes } from './programmes/privacy';
import { privacy as psychosocial } from './psychosocial/privacy';

export const privacy = [
  ...exposure,
  ...authorizations,
  ...equipment,
  ...occurrences,
  ...actions,
  ...committee,
  ...programmes,
  ...psychosocial,
] as const;
