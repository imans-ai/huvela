/**
 * Composition registration of operation group `leaves` of the `time-off` area: its subject kinds,
 * the certificate capability, the neutral notification type, the due-work handlers and the reaction
 * that keeps a sickness's Benefit Case and segments in line; and the `br` pack's implementations of
 * the `time-off.leaves`, `time-off.reporting` and `time-off.protection` ports with their Statutory
 * Datasets. The `generic` pack implements none of them (statutory ports). Run at boot by
 * `server/composition/time-off.ts`, in the group order.
 */
import { registerTimeOffLeaves } from '../../areas/time-off';
import { registerDataset, registerPortImplementation } from '../../kernel/country';
import { brLeaveDatasets, brLeaves, brProtection, brReporting } from '../../packs/br/time-off';

export function register(): void {
  registerTimeOffLeaves();
  registerPortImplementation(brLeaves, brReporting, brProtection);
  registerDataset(...brLeaveDatasets);
}
