/**
 * The `br` Country Pack's Statutory Dataset `pay.social-security-incidences`.
 *
 * The social security incidence codes of a rubric (S-1010 `codIncCP`, "Código de incidência
 * tributária da rubrica para a Previdência Social"), with the headings the layout groups them under
 * and its validation (codes 91 to 98 need a proceeding).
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
const SOURCE = 'eSocial S-1.3, S-1010, codIncCP';

const CONTENT: IncidenceCodesContent = {
  field: 'codIncCP',
  rows: [
    { code: '00', group: null, description: 'Não é base de cálculo', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '01', group: null, description: 'Não é base de cálculo em função de acordos internacionais de previdência social', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '11', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Mensal', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '12', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: '13º salário', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '13', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Exclusiva do empregador - Mensal', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '14', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Exclusiva do empregador - 13° salário', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '15', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Exclusiva do segurado - Mensal', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '16', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Exclusiva do segurado - 13° salário', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '21', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-maternidade mensal, pago pelo empregador', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '22', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-maternidade 13º salário, pago pelo empregador', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '23', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-paternidade mensal, pago pelo empregador', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '24', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-paternidade 13º salário, pago pelo empregador', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '25', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-maternidade mensal, pago pelo INSS', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '26', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-maternidade 13° salário, pago pelo INSS', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '27', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-paternidade mensal, pago pelo INSS', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '28', group: 'Base de cálculo das contribuições sociais - Salário de contribuição', description: 'Salário-paternidade 13° salário, pago pelo INSS', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '31', group: 'Contribuição descontada do segurado sobre salário de contribuição', description: 'Mensal', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '32', group: 'Contribuição descontada do segurado sobre salário de contribuição', description: '13º salário', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '34', group: 'Contribuição descontada do segurado sobre salário de contribuição', description: 'SEST', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '35', group: 'Contribuição descontada do segurado sobre salário de contribuição', description: 'SENAT', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '51', group: 'Outros', description: 'Salário-família', validFrom: null, validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '91', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Mensal', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '92', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: '13º salário', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '93', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Salário-maternidade', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '94', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Salário-maternidade 13º salário', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '95', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Exclusiva do empregador - Mensal', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '96', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Exclusiva do empregador - 13º salário', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '97', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Exclusiva do empregador - Salário-maternidade', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '98', group: 'Suspensão de incidência sobre salário de contribuição em decorrência de decisão judicial', description: 'Exclusiva do empregador - Salário-maternidade 13º salário', validFrom: null, validTo: null, requiresProceeding: true, source: SOURCE },
  ],
  validation: [
    'Para utilização de código [91, 92, 93, 94, 95, 96, 97, 98], é necessária a existência de grupo com informações relativas ao processo.',
  ],
};

export const brSocialSecurityIncidences = defineStatutoryDataset<IncidenceCodesContent>(br, {
  key: 'pay.social-security-incidences',
  labelKey: 'huvela.pack.br.pay.datasets.social_security_incidences',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2014-01-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), S-1010 - Tabela de Rubricas, campo codIncCP (valores válidos e validação); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/index.html#evtTabRubrica' },
      ],
      hash: 'sha256:49da47d7d618c4f6adf7cdf09bc77bec34088482408c47f350235fdc9e236bf8',
      content: CONTENT,
    },
  ],
});
