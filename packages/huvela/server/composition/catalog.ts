/**
 * Composition registration of the `catalog` kernel module: the subject kind of an Organization Item
 * and the example Catalog Kind, then the packs' Catalog tables (`catalog.education-level` of the
 * `br` and `generic` packs). Run once at boot by the composition root, after the country module.
 */
import { registerCatalog } from '../kernel/catalog';
import { registerDataset } from '../kernel/country';
import { brCatalogDatasets } from '../packs/br/catalog';
import { genericCatalogDatasets } from '../packs/generic/catalog';

export function register(): void {
  registerCatalog();
  registerDataset(...brCatalogDatasets, ...genericCatalogDatasets);
}
