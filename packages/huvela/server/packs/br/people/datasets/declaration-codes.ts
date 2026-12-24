/**
 * The `br` Country Pack's Statutory Dataset `people.declaration-codes`.
 *
 * The Statutory Declaration fields of S-2200: race (`racaCor`, with its published validation) and
 * the disability group (`infoDeficiencia`).
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { DeclarationCodesContent } from '../domain/tables';

const CONTENT: DeclarationCodesContent = {
  racaCor: {
    description: 'Etnia e raça do trabalhador, conforme sua autoclassificação (art. 39, § 8º, da Lei 12.288/2010).',
    values: [
      { code: '1', description: 'Branca' },
      { code: '2', description: 'Preta' },
      { code: '3', description: 'Parda' },
      { code: '4', description: 'Amarela' },
      { code: '5', description: 'Indígena' },
      { code: '6', description: 'Não informado' },
    ],
    validation: 'Se dtAdm, dtExercicio, sucessaoVinc/dtTransf ou transfDom/dtTransf (maior data entre elas) for igual ou posterior a [2024-04-22], não pode ser informado o valor [6].',
  },
  infoDeficiencia: {
    fields: [
      { field: 'defFisica', description: 'Deficiência física.' },
      { field: 'defVisual', description: 'Deficiência visual.' },
      { field: 'defAuditiva', description: 'Deficiência auditiva.' },
      { field: 'defMental', description: 'Deficiência mental.' },
      { field: 'defIntelectual', description: 'Deficiência intelectual.' },
      { field: 'reabReadap', description: 'Informar se o trabalhador é reabilitado (empregado) ou readaptado (servidor público/militar).' },
    ],
    values: [
      { code: 'S', description: 'Sim' },
      { code: 'N', description: 'Não' },
    ],
  },
};

export const brDeclarationCodes = defineStatutoryDataset<DeclarationCodesContent>(br, {
  key: 'people.declaration-codes',
  labelKey: 'huvela.pack.br.people.datasets.declaration_codes',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), S-2200, grupo trabalhador, campo racaCor, e grupo infoDeficiencia (valores válidos e validação); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/index.html' },
      ],
      hash: 'sha256:2e7253f4c6c61dc2bb00b6d196af9bb4368fe8a86cd243bb68750edb00016e1b',
      content: CONTENT,
    },
  ],
});
