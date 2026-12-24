/**
 * Composition registration of the `privacy` kernel module: its subject kinds, Work Kind handlers and
 * merge re-pointing, and the packs' `privacy` parts (the `br` retention minima and legal bases; the
 * `generic` pack ships none). Run once at boot by the composition root, after the country module.
 *
 * The declarations themselves are registered by `server/plugins/privacy.ts` from the composition
 * root's list, which this file cannot import without a cycle.
 */
import { registerDataset } from '../kernel/country';
import { registerPrivacy } from '../kernel/privacy';
import { brPrivacyDatasets } from '../packs/br/privacy';
import { genericPrivacyDatasets } from '../packs/generic/privacy';

export function register(): void {
  registerPrivacy();
  registerDataset(...brPrivacyDatasets, ...genericPrivacyDatasets);
}
