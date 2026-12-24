/**
 * The `br` Country Pack's Statutory Dataset `pay.income-tax-incidences`.
 *
 * eSocial Tabela 21, Códigos de Incidência Tributária da Rubrica para o IRRF: the income tax
 * incidence of a rubric (S-1010 `codIncIRRF`), whole, with the headings the table groups the
 * codes under, their dates, and the S-1010 validation (codes 9X and 9XXX need a proceeding).
 *
 * Taken from the official layout pages of the eSocial (gov.br) on 2026-11-14; codes, descriptions
 * and dates exactly as published, never typed from memory. A later layout revision is a new
 * version, never an edit of this one. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';
import type { IncidenceCodesContent } from '../domain/tables';

/** What every row cites: the publication it is taken from. */
const SOURCE = 'eSocial S-1.3, Anexo I, Tabela 21';

const CONTENT: IncidenceCodesContent = {
  field: 'codIncIRRF',
  rows: [
    { code: '0', group: null, description: 'Rendimento não tributável', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '1', group: null, description: 'Rendimento não tributável em função de acordos internacionais de bitributação', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '9', group: null, description: 'Verba transitada pela folha de pagamento de natureza diversa de rendimento ou retenção/isenção/dedução de IR (exemplo: desconto de convênio farmácia, desconto de consignações, etc.)', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '11', group: 'Rendimento tributável (base de cálculo do IR)', description: 'Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '12', group: 'Rendimento tributável (base de cálculo do IR)', description: '13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '13', group: 'Rendimento tributável (base de cálculo do IR)', description: 'Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '14', group: 'Rendimento tributável (base de cálculo do IR)', description: 'PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '15', group: 'Rendimento tributável (base de cálculo do IR)', description: 'Rendimentos Recebidos Acumuladamente - RRA', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '31', group: 'Retenção do IRRF efetuada sobre', description: 'Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '32', group: 'Retenção do IRRF efetuada sobre', description: '13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '33', group: 'Retenção do IRRF efetuada sobre', description: 'Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '34', group: 'Retenção do IRRF efetuada sobre', description: 'PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '35', group: 'Retenção do IRRF efetuada sobre', description: 'Rendimentos Recebidos Acumuladamente - RRA', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '41', group: 'Dedução do rendimento tributável do IRRF', description: 'Previdência Social Oficial - PSO - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '42', group: 'Dedução do rendimento tributável do IRRF', description: 'PSO - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '43', group: 'Dedução do rendimento tributável do IRRF', description: 'PSO - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '44', group: 'Dedução do rendimento tributável do IRRF', description: 'PSO - RRA', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '46', group: 'Dedução do rendimento tributável do IRRF', description: 'Previdência complementar - Salário mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '47', group: 'Dedução do rendimento tributável do IRRF', description: 'Previdência complementar - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '48', group: 'Dedução do rendimento tributável do IRRF', description: 'Previdência complementar - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '51', group: 'Dedução do rendimento tributável do IRRF', description: 'Pensão alimentícia - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '52', group: 'Dedução do rendimento tributável do IRRF', description: 'Pensão alimentícia - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '53', group: 'Dedução do rendimento tributável do IRRF', description: 'Pensão alimentícia - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '54', group: 'Dedução do rendimento tributável do IRRF', description: 'Pensão alimentícia - PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '55', group: 'Dedução do rendimento tributável do IRRF', description: 'Pensão alimentícia - RRA', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '61', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '62', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '63', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundação de previdência complementar do servidor público - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '64', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundação de previdência complementar do servidor público - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '65', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundação de previdência complementar do servidor público - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '66', group: 'Dedução do rendimento tributável do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '68', group: 'Dedução do rendimento tributável do IRRF', description: 'Desconto simplificado mensal', validFrom: '2023-05-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '67', group: 'Dedução do rendimento tributável para uso exclusivo na Declaração de Ajuste Anual', description: 'Plano privado coletivo de assistência à saúde', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '70', group: 'Rendimento não tributável ou isento do IRRF', description: 'Parcela isenta 65 anos - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '71', group: 'Rendimento não tributável ou isento do IRRF', description: 'Parcela isenta 65 anos - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '72', group: 'Rendimento não tributável ou isento do IRRF', description: 'Diárias', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '73', group: 'Rendimento não tributável ou isento do IRRF', description: 'Ajuda de custo', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '74', group: 'Rendimento não tributável ou isento do IRRF', description: 'Indenização e rescisão de contrato, inclusive a título de PDV e acidentes de trabalho', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '75', group: 'Rendimento não tributável ou isento do IRRF', description: 'Abono pecuniário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '76', group: 'Rendimento não tributável ou isento do IRRF', description: 'Rendimento de beneficiário com moléstia grave ou acidente em serviço - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '77', group: 'Rendimento não tributável ou isento do IRRF', description: 'Rendimento de beneficiário com moléstia grave ou acidente em serviço - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '78', group: 'Rendimento não tributável ou isento do IRRF', description: 'Valores pagos a titular ou sócio de microempresa ou empresa de pequeno porte, exceto pró-labore e aluguéis', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '700', group: 'Rendimento não tributável ou isento do IRRF', description: 'Auxílio moradia', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '701', group: 'Rendimento não tributável ou isento do IRRF', description: 'Parte não tributável do valor de serviço de transporte de passageiros ou cargas', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '702', group: 'Rendimento não tributável ou isento do IRRF', description: 'Bolsa médico residente - remuneração mensal', validFrom: '2024-12-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '703', group: 'Rendimento não tributável ou isento do IRRF', description: 'Bolsa médico residente - 13º salário', validFrom: '2024-12-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '704', group: 'Rendimento não tributável ou isento do IRRF', description: 'Juros de mora recebidos, devidos pelo atraso no pagamento de remuneração por exercício de emprego, cargo ou função', validFrom: '2024-12-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '79', group: 'Rendimento não tributável ou isento do IRRF', description: 'Outras isenções (o nome da rubrica deve ser claro para identificação da natureza dos valores)', validFrom: '2015-10-01', validTo: null, requiresProceeding: false, source: SOURCE },
    { code: '81', group: 'Demandas judiciais', description: 'Depósito judicial', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '82', group: 'Demandas judiciais', description: 'Compensação judicial do ano-calendário', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '83', group: 'Demandas judiciais', description: 'Compensação judicial de anos anteriores', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: false, source: SOURCE },
    { code: '91', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'Remuneração mensal', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: true, source: SOURCE },
    { code: '92', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: '13º salário', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: true, source: SOURCE },
    { code: '93', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'Férias', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: true, source: SOURCE },
    { code: '94', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'PLR', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: true, source: SOURCE },
    { code: '95', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'RRA', validFrom: '2015-10-01', validTo: '2021-06-30', requiresProceeding: true, source: SOURCE },
    { code: '9011', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9012', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: '13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9013', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9014', group: 'Exigibilidade suspensa - Rendimento tributável (base de cálculo do IR)', description: 'PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9031', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9032', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: '13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9033', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9034', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9831', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Depósito judicial - Mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9832', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Depósito judicial - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9833', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Depósito judicial - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9834', group: 'Exigibilidade suspensa - Retenção do IRRF efetuada sobre', description: 'Depósito judicial - PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9041', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Previdência Social Oficial - PSO - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9042', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'PSO - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9043', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'PSO - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9046', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Previdência complementar - Salário mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9047', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Previdência complementar - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9048', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Previdência complementar - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9051', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Pensão alimentícia - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9052', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Pensão alimentícia - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9053', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Pensão alimentícia - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9054', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Pensão alimentícia - PLR', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9061', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9062', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9063', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundação de previdência complementar do servidor público - Remuneração mensal', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9064', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundação de previdência complementar do servidor público - 13º salário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9065', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundação de previdência complementar do servidor público - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9066', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Fundo de Aposentadoria Programada Individual - FAPI - Férias', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9067', group: 'Exigibilidade suspensa - Dedução da base de cálculo do IRRF', description: 'Plano privado coletivo de assistência à saúde', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9082', group: 'Compensação judicial', description: 'Compensação judicial do ano-calendário', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
    { code: '9083', group: 'Compensação judicial', description: 'Compensação judicial de anos anteriores', validFrom: '2015-10-01', validTo: null, requiresProceeding: true, source: SOURCE },
  ],
  validation: [
    'Deve ser um código válido e existente na Tabela 21. Para utilização de código [9X] ou [9XXX], é necessária a existência de grupo com informações relativas ao processo.',
  ],
};

export const brIncomeTaxIncidences = defineStatutoryDataset<IncidenceCodesContent>(br, {
  key: 'pay.income-tax-incidences',
  labelKey: 'huvela.pack.br.pay.datasets.income_tax_incidences',
  versions: [
    {
      version: 'S-1.3-2026-10-20',
      validFrom: '2015-10-01',
      validTo: null,
      publishedAt: '2026-10-20',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'eSocial, leiautes versão S-1.3 (consolidada até a NT 07/2026 rev. 20/10/2026), Anexo I, Tabelas, Tabela 21 - Códigos de Incidência Tributária da Rubrica para o IRRF, e S-1010, campo codIncIRRF (validação); obtido em 2026-11-14', url: 'https://www.gov.br/esocial/pt-br/documentacao-tecnica/leiautes-esocial-versao-s-1-3-nt-07-2026-rev-20-10-2026/tabelas.html#21' },
      ],
      hash: 'sha256:68b7a84cdc1e74abc0ab68cb13d6bb0111a2aeb963c45deaed75938bdb9480e7',
      content: CONTENT,
    },
  ],
});
