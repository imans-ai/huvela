/**
 * Business days in a country without a pack of its own (`calendar.day-kinds`): Monday to Friday for
 * every purpose. The `generic` pack ships no holidays: the Organization adds the public holidays of
 * each Legal Entity and Establishment, and the calendar says that only those are known.
 */
import type { DayKindsContent } from '../../../kernel/calendar/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { generic } from '../pack';

const SOURCE = 'Huvela default for countries without a pack: Monday to Friday';

const content: DayKindsContent = {
  labour: { restDays: [6, 7], closedBy: ['national', 'subdivision', 'municipal', 'employer'], source: SOURCE },
  banking: { restDays: [6, 7], closedBy: ['national', 'subdivision', 'municipal'], source: SOURCE },
};

export const genericDayKinds = defineStatutoryDataset<DayKindsContent>(generic, {
  key: 'calendar.day-kinds',
  labelKey: 'huvela.calendar.datasets.day_kinds',
  versions: [
    {
      version: '2026.1',
      validFrom: '1970-01-01',
      validTo: null,
      publishedAt: '2026-11-14',
      coverageUntil: '9999-12-31',
      sources: [{ title: SOURCE }],
      hash: 'sha256:6e35cd9ea6935e4ae0f5953494a3141d63c5c42e7f9354516b95f1578b2d2958',
      content,
    },
  ],
});
