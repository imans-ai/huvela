/**
 * Composition registration of the `benefits` area: runs every operation group's registration
 * (`./benefits/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { registerBenefitsMerge } from '../areas/benefits';
import { register as plans } from './benefits/plans';
import { register as eligibility } from './benefits/eligibility';
import { register as enrolments } from './benefits/enrolments';
import { register as transport } from './benefits/transport';
import { register as entitlements } from './benefits/entitlements';
import { register as providers } from './benefits/providers';
import { register as continuation } from './benefits/continuation';

const parts = [
  plans,
  eligibility,
  enrolments,
  transport,
  entitlements,
  providers,
  continuation,
] as const;

export function register(): void {
  registerBenefitsMerge();
  for (const part of parts) part();
}
