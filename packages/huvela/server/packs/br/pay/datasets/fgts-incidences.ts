/**
 * The `br` Country Pack's Statutory Dataset `pay.fgts-incidences`.
 *
 * The FGTS incidence codes of a rubric (S-1010 `codIncFGTS`, "Código de incidência da rubrica
 * para o Fundo de Garantia do Tempo de Serviço - FGTS") and its validation (codes 91 to 93 need a
 * proceeding; 31 is required for, and only for, the nature 9253).
 *
 * The field domain carries no dates: the version applies the codes in force in the layout to every
 * fact date from 2014-01-01 (needs-validation: br.pay.incidence-dates).
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { IncidenceCodesContent } from '../domain/tables';

/** What every row cites: the publication it is taken from. */
const SOURCE = 'eSocial S-1.3, S-1010, codIncFGTS';

const CONTENT: IncidenceCodesContent = {
  field: 'codIncFGTS',
  rows: [
    { code: '00', group: null, description: 'Não é base de cálculo do FGTS', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '11', group: null, description: 'Base de cálculo do FGTS mensal', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '12', group: null, description: 'Base de cálculo do FGTS 13° salário', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '21', group: null, description: 'Base de cálculo do FGTS aviso prévio indenizado', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '31', group: null, description: 'Desconto eConsignado', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '91', group: null, description: 'Incidência suspensa em decorrência de decisão judicial - FGTS mensal', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '92', group: null, description: 'Incidência suspensa em decorrência de decisão judicial - FGTS 13º salário', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '93', group: null, description: 'Incidência suspensa em decorrência de decisão judicial - FGTS aviso prévio indenizado', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
  ],
  validation: [
    'Para utilização de código [91, 92, 93], é necessária a existência de grupo com informações relativas ao processo. A utilização do código [31] é obrigatória e exclusiva quando natRubr = [9253].',
  ],
};

export const brFgtsIncidences = defineStatutoryDataset<IncidenceCodesContent>(br, {
  key: 'pay.fgts-incidences',
  labelKey: 'huvela.pack.br.pay.datasets.fgts_incidences',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), S-1010 - Tabela de Rubricas, campo codIncFGTS (valores válidos e validação); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/index.html#evtTabRubrica' },
      ],
      hash: 'sha256:fa904752243bbb8f1afa942740da8c9a368214011db31a6f6c59fc2615d201d5',
      content: CONTENT,
    },
  ],
});
