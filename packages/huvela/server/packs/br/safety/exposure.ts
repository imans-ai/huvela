import { implementPort } from '../../../kernel/country/ports';
import { exposurePort } from '../../../areas/safety/ports';
import { br } from '../pack';

export const brSafetyExposure = implementPort(br, exposurePort, {
  // eSocial S-2240 / Tabela 24.
  absenceCode: '09.01.001',
  hazardPay: true,
  classifySocialSecurity: (conclusions) => {
    const qualifying = new Set(conclusions.flatMap(({ years }) => years === null ? [] : [years]));
    if (!conclusions.length || qualifying.size > 1) return null;
    const [years] = qualifying;
    return years === undefined ? 'none' : `${years}_years`;
  },
  // Recorded transcriptions use these activity factors and can mark other sourced prohibitions.
  prohibitsMinor: codes => codes.some(code => ['electricity', 'work_at_height'].includes(code)),
  // NR-4: the CNAE table awaits specialist validation.
  riskGrade: () => ({ grade: null, version: 'nr4-risk-grades-incomplete', state: 'needs_review' }),
});
