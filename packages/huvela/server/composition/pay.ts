/**
 * Composition registration of the `pay` area: runs every operation group's registration
 * (`./pay/<group>.ts`) once at boot, in group order. A group with no such part is not listed.
 */
import { register as base } from './pay/base';
import { register as elements } from './pay/elements';
import { register as recurring } from './pay/recurring';
import { register as authorisations } from './pay/authorisations';
import { register as accounts } from './pay/accounts';
import { register as tax } from './pay/tax';
import { register as employer } from './pay/employer';
import { register as adjustments } from './pay/adjustments';

const parts = [
  base,
  elements,
  recurring,
  authorisations,
  accounts,
  tax,
  employer,
  adjustments,
] as const;

export function register(): void {
  for (const part of parts) part();
}
