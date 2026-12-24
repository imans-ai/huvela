/**
 * The `generic` Country Pack's Catalog tables, registered from the catalog module's composition
 * file.
 *
 * - `catalog.education-level`: the levels of the International Standard Classification of
 *   Education (ISCED 2011, UNESCO), for the example Catalog Kind `people.education_level`, in
 *   countries without a pack of their own. No mapping is required: no government file reads them.
 */
import type { OfficialCatalogContent } from '../../../kernel/catalog/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { generic } from '../pack';

const level = (code: string) => ({ code, labelKey: `huvela.pack.generic.catalog.education_level.isced_${code}` });

const EDUCATION_LEVELS: OfficialCatalogContent = {
  mappingRequired: false,
  items: ['0', '1', '2', '3', '4', '5', '6', '7', '8'].map(level),
};

export const genericEducationLevels = defineStatutoryDataset<OfficialCatalogContent>(generic, {
  key: 'catalog.education-level',
  labelKey: 'huvela.pack.generic.catalog.datasets.education_level',
  versions: [
    {
      version: '2011.1',
      validFrom: '2011-11-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'UNESCO Institute for Statistics, International Standard Classification of Education: ISCED 2011', url: 'https://uis.unesco.org/en/topic/international-standard-classification-education-isced' }],
      hash: 'sha256:577e647cf7c6d20418ca8f3eff85d734c9417467777187b2848ffdbf38a4c810',
      content: EDUCATION_LEVELS,
    },
  ],
});

export const genericCatalogDatasets = [genericEducationLevels];
