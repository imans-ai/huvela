/**
 * Composition registration of the `obligations` area: runs every operation group's registration
 * (`./obligations/<group>.ts`) once at boot, in group order. A group with no such part is not
 * listed.
 */
import { register as registerGroup } from './obligations/register';
import { register as definitions } from './obligations/definitions';
import { register as filings } from './obligations/filings';
import { register as analytics } from './obligations/analytics';

const parts = [
  registerGroup,
  definitions,
  filings,
  analytics,
] as const;

export function register(): void {
  for (const part of parts) part();
}
