/**
 * The `br` Country Pack's Statutory Dataset `people.dependant-relations`.
 *
 * eSocial Tabela 07, Tipos de Dependente: the relations a Dependant may have to the Person.
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { DependantRelationsContent } from '../domain/tables';

const CONTENT: DependantRelationsContent = {
  table: '07',
  rows: [
    { code: '01', description: 'Cônjuge', validFrom: '2014-01-01', validTo: null },
    { code: '02', description: 'Companheiro(a) com o(a) qual tenha filho ou viva há mais de 5 (cinco) anos ou possua declaração de união estável', validFrom: '2018-01-08', validTo: null },
    { code: '03', description: 'Filho(a) ou enteado(a)', validFrom: '2018-01-08', validTo: null },
    { code: '04', description: 'Filho(a) ou enteado(a), universitário(a) ou cursando escola técnica de 2º grau', validFrom: '2018-01-08', validTo: '2023-04-25' },
    { code: '06', description: 'Irmão(ã), neto(a) ou bisneto(a) sem arrimo dos pais, do(a) qual detenha a guarda judicial', validFrom: '2018-01-08', validTo: null },
    { code: '07', description: 'Irmão(ã), neto(a) ou bisneto(a) sem arrimo dos pais, universitário(a) ou cursando escola técnica de 2° grau, do(a) qual detenha a guarda judicial', validFrom: '2018-01-08', validTo: '2023-04-25' },
    { code: '09', description: 'Pais, avós e bisavós', validFrom: '2014-01-01', validTo: null },
    { code: '10', description: 'Menor pobre do qual detenha a guarda judicial', validFrom: '2018-01-08', validTo: null },
    { code: '11', description: 'A pessoa absolutamente incapaz, da qual seja tutor ou curador', validFrom: '2014-01-01', validTo: null },
    { code: '12', description: 'Ex-cônjuge', validFrom: '2018-01-08', validTo: null },
    { code: '99', description: 'Agregado/Outros', validFrom: '2014-01-01', validTo: null },
  ],
};

export const brDependantRelations = defineStatutoryDataset<DependantRelationsContent>(br, {
  key: 'people.dependant-relations',
  labelKey: 'huvela.pack.br.people.datasets.dependant_relations',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), Anexo I, Tabelas, Tabela 07 - Tipos de Dependente; obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/tabelas.html#07' },
      ],
      hash: 'sha256:c1759f1eff7a4a732fc0e3dfba0936d85bff43c441f20688f6057f9c3f3bf492',
      content: CONTENT,
    },
  ],
});
