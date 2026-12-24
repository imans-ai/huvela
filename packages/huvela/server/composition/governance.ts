/**
 * Composition registration of the `governance` area: its subject kinds, the consent-purpose
 * Catalog, merge re-pointing, and the `br` pack's governance deadlines (the `generic` pack ships
 * none, so its requests and incidents show no legal deadline). Run once at boot by the composition
 * root, after the kernel modules it builds on.
 */
import { registerGovernance } from '../areas/governance';
import { registerDataset } from '../kernel/country';
import { brGovernanceDatasets } from '../packs/br/governance';

export function register(): void {
  registerGovernance();
  registerDataset(...brGovernanceDatasets);
}
