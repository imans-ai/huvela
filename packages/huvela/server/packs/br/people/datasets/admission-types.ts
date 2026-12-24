/**
 * The `br` Country Pack's Statutory Dataset `people.admission-types`.
 *
 * The admission types of S-2200 (`tpAdmissao`), of which 2 and 4 report a group transfer and a
 * succession (see `../domain/chains.ts`).
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { FieldDomainContent } from '../domain/tables';

const CONTENT: FieldDomainContent = {
  field: 'tpAdmissao',
  rows: [
    { code: '1', description: 'Admissão' },
    { code: '2', description: 'Transferência de empresa do mesmo grupo econômico ou transferência entre órgãos do mesmo Ente Federativo' },
    { code: '3', description: 'Transferência de empresa consorciada ou de consórcio' },
    { code: '4', description: 'Transferência por motivo de sucessão, incorporação, cisão ou fusão' },
    { code: '5', description: 'Transferência do empregado doméstico para outro representante da mesma unidade familiar' },
    { code: '6', description: 'Mudança de CPF' },
    { code: '7', description: 'Transferência quando a empresa sucedida é considerada inapta por inexistência de fato' },
  ],
};

export const brAdmissionTypes = defineStatutoryDataset<FieldDomainContent>(br, {
  key: 'people.admission-types',
  labelKey: 'huvela.pack.br.people.datasets.admission_types',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), S-2200, grupo infoCeletista, campo tpAdmissao (valores válidos); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/index.html' },
      ],
      hash: 'sha256:0f78c11c5b81c0d6065308cad31398af5ed726096ce7d7980e24376a51be46d2',
      content: CONTENT,
    },
  ],
});
