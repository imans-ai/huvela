/**
 * Processing Registry declarations of the `benefits` area: every operation group's part, in group
 * order. Read by the composition root. A group with no such part is not listed.
 */
import { privacy as eligibility } from './eligibility/privacy';
import { privacy as enrolments } from './enrolments/privacy';
import { privacy as transport } from './transport/privacy';
import { privacy as entitlements } from './entitlements/privacy';
import { privacy as providers } from './providers/privacy';
import { privacy as continuation } from './continuation/privacy';

export const privacy = [
  ...eligibility,
  ...enrolments,
  ...transport,
  ...entitlements,
  ...providers,
  ...continuation,
] as const;
