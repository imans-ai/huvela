/**
 * The `br` Country Pack's Catalog tables, registered from the catalog module's composition file.
 *
 * - `catalog.education-level`: the education levels of the eSocial worker registration (S-2200,
 *   `grauInstr`), for the example Catalog Kind `people.education_level`. An Organization Item must
 *   map to one of them, since the government file carries only the official code. Codes and names
 *   as published in the eSocial layouts; an example until the people area takes the kind over and a
 *   specialist confirms the table. Not legal advice.
 */
import type { OfficialCatalogContent } from '../../../kernel/catalog/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

const level = (code: string) => ({ code, labelKey: `huvela.pack.br.catalog.education_level.level_${code}` });

const EDUCATION_LEVELS: OfficialCatalogContent = {
  mappingRequired: true,
  items: ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12'].map(level),
};

export const brEducationLevels = defineStatutoryDataset<OfficialCatalogContent>(br, {
  key: 'catalog.education-level',
  labelKey: 'huvela.pack.br.catalog.datasets.education_level',
  versions: [
    {
      version: '2018.1',
      validFrom: '2018-01-08',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [{ title: 'eSocial, leiautes S-1.3: S-2200, grupo dadosTrabalhador, campo grauInstr', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-v-s-1.3' }],
      hash: 'sha256:6c42970ce5b2827885af28ea5501da66bd8cbfbd97ed16f2d3b836a7c922f10d',
      content: EDUCATION_LEVELS,
    },
  ],
});

export const brCatalogDatasets = [brEducationLevels];
