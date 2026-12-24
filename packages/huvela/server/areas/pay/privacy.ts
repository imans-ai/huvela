/**
 * Processing Registry declarations of the `pay` area: every operation group's part, in group order.
 * Read by the composition root. A group with no such part is not listed.
 */
import { privacy as base } from './base/privacy';
import { privacy as recurring } from './recurring/privacy';
import { privacy as authorisations } from './authorisations/privacy';
import { privacy as accounts } from './accounts/privacy';
import { privacy as tax } from './tax/privacy';
import { privacy as employer } from './employer/privacy';
import { privacy as adjustments } from './adjustments/privacy';

export const privacy = [
  ...base,
  ...recurring,
  ...authorisations,
  ...accounts,
  ...tax,
  ...employer,
  ...adjustments,
] as const;
