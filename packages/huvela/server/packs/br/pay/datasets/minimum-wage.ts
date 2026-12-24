/**
 * The `br` Country Pack's Statutory Dataset `pay.minimum-wage`.
 *
 * The national minimum wage, per month for the full-time week of 44 hours (CF art. 7, IV; stated
 * by a decree each year), the statutory candidate of the Rule Parameter `pay.salary_floor`. One
 * version per decree, read by the fact date of the base pay. A state floor or an agreement floor
 * is not here: those are Collective Agreement clauses and Company Policy rows.
 *
 * Taken from the decrees on planalto.gov.br on 2026-11-14, values exactly as published. A later
 * decree is a new version, never an edit of one of these. Not legal advice.
 */
import { defineStatutoryDataset } from '../../../../kernel/country/ports';
import { br } from '../../pack';

/** What one version holds: the monthly minimum wage and the weekly hours it is stated for. */
export interface MinimumWageContent {
  readonly monthly: { readonly amount: string; readonly currency: 'BRL' };
  readonly weeklyHours: number;
  readonly reference: string;
}

const content2024: MinimumWageContent = { monthly: { amount: '1412.00', currency: 'BRL' }, weeklyHours: 44, reference: 'Decreto 11.864/2023, art. 1º' };
const content2025: MinimumWageContent = { monthly: { amount: '1518.00', currency: 'BRL' }, weeklyHours: 44, reference: 'Decreto 12.342/2024, art. 1º' };
const content2026: MinimumWageContent = { monthly: { amount: '1621.00', currency: 'BRL' }, weeklyHours: 44, reference: 'Decreto 12.797/2025, art. 1º' };

export const brMinimumWage = defineStatutoryDataset<MinimumWageContent>(br, {
  key: 'pay.minimum-wage',
  labelKey: 'huvela.pack.br.pay.datasets.minimum_wage',
  versions: [
    {
      version: '2024',
      validFrom: '2024-01-01',
      validTo: '2024-12-31',
      publishedAt: '2023-12-27',
      coverageUntil: '2024-12-31',
      sources: [
        { title: 'Decreto nº 11.864, de 27 de dezembro de 2023, dispõe sobre o valor do salário mínimo a vigorar a partir de 1º de janeiro de 2024; obtido em 2026-11-14 (TRT-MG, tabela de salário mínimo, portal.trt3.jus.br)', url: 'https://portal.trt3.jus.br/internet/servicos/valores/salario-minimo' },
      ],
      hash: 'sha256:982bbbea0756144bc4483ba905b845d04502109af3b55674561c43b2505062cd',
      content: content2024,
    },
    {
      version: '2025',
      validFrom: '2025-01-01',
      validTo: '2025-12-31',
      publishedAt: '2024-12-30',
      coverageUntil: '2025-12-31',
      sources: [
        { title: 'Decreto nº 12.342, de 30 de dezembro de 2024, art. 1º; obtido em 2026-11-14', url: 'https://www.planalto.gov.br/ccivil_03/_Ato2023-2026/2024/Decreto/D12342.htm' },
      ],
      hash: 'sha256:263a4b8da876d8bb8b58fea463122692cb5ede9804b8c4e6d47675e639d4232f',
      content: content2025,
    },
    {
      version: '2026',
      validFrom: '2026-01-01',
      validTo: null,
      publishedAt: '2025-12-23',
      coverageUntil: '2026-12-31',
      sources: [
        { title: 'Decreto nº 12.797, de 23 de dezembro de 2025, art. 1º; obtido em 2026-11-14', url: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/decreto/D12797.htm' },
      ],
      hash: 'sha256:79b2c6d184dfc6fab54c83232320ea5a37f52017d170c9490a4fe5fd3312ab29',
      content: content2026,
    },
  ],
});
