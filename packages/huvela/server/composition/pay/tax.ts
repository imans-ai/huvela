/**
 * Composition registration of operation group `tax` of the `pay` area: the Brazil pack's
 * `pay.records` (Tax Profile, Pay Declarations, Employer Pay Settings and Tax Allocations; the
 * `generic` pack implements none, "records only") and the group's subject kinds. Run at boot by
 * `server/composition/pay.ts`, in the group order.
 */
import { registerPortImplementation } from '../../kernel/country';
import { registerPayTax } from '../../areas/pay';
import { brPayRecords } from '../../packs/br/pay';

export function register(): void {
  registerPortImplementation(brPayRecords);
  registerPayTax();
}
