/**
 * What a business day is in Brazil, per purpose (`calendar.day-kinds`, ADR 0005). Not legal advice;
 * a specialist should confirm both definitions.
 *
 * - `labour`: Monday to Saturday. The weekly paid rest falls preferably on Sunday and no one works on
 *   civil or religious holidays (Lei 605/1949, arts. 1º and 8º); Saturday is a business day for
 *   labour periods unless the schedule or a collective agreement says otherwise (vacation is
 *   counted in calendar days and may not start in the two days before a holiday or the weekly rest,
 *   CLT art. 134, § 3º). Every holiday closes the day, the employer's own too.
 * - `banking`: Monday to Friday, closed on national holidays (Resolução CMN 4.880/2020 on the days
 *   that are not business days for financial-market operations). FGTS and DCTFWeb due dates move
 *   by this kind.
 */
import type { DayKindsContent } from '../../../kernel/calendar/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

const content: DayKindsContent = {
  labour: {
    restDays: [7],
    closedBy: ['national', 'subdivision', 'municipal', 'employer'],
    source: 'Lei 605/1949, arts. 1º and 8º',
  },
  banking: {
    restDays: [6, 7],
    closedBy: ['national'],
    source: 'Resolução CMN 4.880/2020',
  },
};

export const brDayKinds = defineStatutoryDataset<DayKindsContent>(br, {
  key: 'calendar.day-kinds',
  labelKey: 'huvela.pack.br.calendar.datasets.day_kinds',
  versions: [
    {
      version: '2026.1',
      validFrom: '2000-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: [
        { title: 'Lei 605/1949', url: 'https://www.planalto.gov.br/ccivil_03/leis/l0605.htm' },
        { title: 'Resolução CMN 4.880/2020' },
      ],
      hash: 'sha256:8c8561c2e2402b02e31c85b259106e7490be6c8d2deea89effc124d8d5fd1ad7',
      content,
    },
  ],
});
