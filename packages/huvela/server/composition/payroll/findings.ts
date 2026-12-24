/**
 * Composition registration of operation group `findings` of the `payroll` area: the area's own
 * Payroll Finding checks. Other modules register theirs from their own composition files
 * (`./benefits.ts`).
 */
import { baseFindingChecks, registerFindingCheck } from '../../areas/payroll';

export function register(): void {
  for (const check of baseFindingChecks) registerFindingCheck(check);
}
