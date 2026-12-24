/**
 * Brazil's national holidays and the state holidays of São Paulo, Amazonas and Paraná, one version
 * per year (`calendar.holidays`, ADR 0005). A published version is never edited: a correction is a
 * new version with a later `publishedAt`, and the pack's release is raised with it.
 *
 * What the law makes a holiday, and what it does not (Lei 605/1949 and Lei 9.093/1995 are the rules
 * on rest days and holidays; this is not legal advice):
 * - National civil holidays: Lei 662/1949, art. 1º, as worded by Lei 10.607/2002 (1 January,
 *   21 April, 1 May, 7 September, 2 and 15 November, 25 December); Lei 6.802/1980 (12 October);
 *   Lei 14.759/2023 (20 November).
 * - Good Friday: Lei 9.093/1995, art. 2º makes religious holidays municipal (at most four, Good
 *   Friday among them); the federal government's yearly ordinance lists it as a national holiday
 *   and nearly every municipality declares it, so it ships here, with that source.
 * - Carnival and Corpus Christi are optional days off of the federal administration (pontos
 *   facultativos), not holidays: they are not here. Where a municipality makes Corpus Christi a
 *   holiday, the Organization adds it.
 * - State holidays: each state's "data magna" fixed by state law (Lei 9.093/1995, art. 1º, II).
 *   Paraná has none: Lei estadual 18.384/2014 says 19 December is not a civil holiday. Paraná is
 *   still listed as covered, so the screen says its state holidays are known (there are none).
 * - Municipal holidays are not shipped: the Organization adds those of each Establishment, and the
 *   screen says where they are unknown.
 */
import type { HolidaysContent, PackHoliday } from '../../../kernel/calendar/ports';
import { defineStatutoryDataset } from '../../../kernel/country/ports';
import { br } from '../pack';

const LEI_662 = 'Lei 662/1949, art. 1º (redação da Lei 10.607/2002)';
const LEI_6802 = 'Lei 6.802/1980, art. 1º';
const LEI_14759 = 'Lei 14.759/2023, art. 1º';
const LEI_9093_GOOD_FRIDAY = 'Lei 9.093/1995, art. 2º; listed as a national holiday by the federal yearly ordinance';
const SP_DATA_MAGNA = 'Lei estadual SP 9.497/1997 (data magna, Lei 9.093/1995, art. 1º, II)';
const AM_DATA_MAGNA = 'Lei Promulgada AM 25/1977 (data magna, Lei 9.093/1995, art. 1º, II)';
const AM_UNCONFIRMED = 'The state law\'s text was not read; it is cited by Amazonas decrees of 2016 and 2017, and Manaus\'s calendar also lists the day under its Lei Orgânica. The state has moved the day off in some years by decree.';

const national = (date: string, code: string, source: string, unconfirmed: string | null = null): PackHoliday =>
  ({ date, code, scope: 'national', subdivision: null, source, unconfirmed });

const state = (date: string, code: string, subdivision: string, source: string, unconfirmed: string | null = null): PackHoliday =>
  ({ date, code, scope: 'subdivision', subdivision, source, unconfirmed });

const COVERAGE = { national: true, subdivisions: ['SP', 'AM', 'PR'], municipalities: [] };
const LABEL_PREFIX = 'huvela.pack.br.calendar.holidays';

const content2026: HolidaysContent = {
  labelPrefix: LABEL_PREFIX,
  coverage: COVERAGE,
  holidays: [
    national('2026-01-01', 'confraternizacao_universal', LEI_662),
    national('2026-04-03', 'paixao_de_cristo', `${LEI_9093_GOOD_FRIDAY} (Portaria MGI 11.460/2025)`),
    national('2026-04-21', 'tiradentes', LEI_662),
    national('2026-05-01', 'dia_do_trabalho', LEI_662),
    state('2026-07-09', 'revolucao_constitucionalista', 'SP', SP_DATA_MAGNA),
    state('2026-09-05', 'elevacao_do_amazonas', 'AM', AM_DATA_MAGNA, AM_UNCONFIRMED),
    national('2026-09-07', 'independencia', LEI_662),
    national('2026-10-12', 'nossa_senhora_aparecida', LEI_6802),
    national('2026-11-02', 'finados', LEI_662),
    national('2026-11-15', 'proclamacao_da_republica', LEI_662),
    national('2026-11-20', 'consciencia_negra', LEI_14759),
    national('2026-12-25', 'natal', LEI_662),
  ],
};

const content2027: HolidaysContent = {
  labelPrefix: LABEL_PREFIX,
  coverage: COVERAGE,
  holidays: [
    national('2027-01-01', 'confraternizacao_universal', LEI_662),
    national('2027-03-26', 'paixao_de_cristo', LEI_9093_GOOD_FRIDAY, 'The date is the Friday before Easter (28 March 2027); the federal ordinance for 2027 was not yet published when this version was.'),
    national('2027-04-21', 'tiradentes', LEI_662),
    national('2027-05-01', 'dia_do_trabalho', LEI_662),
    state('2027-07-09', 'revolucao_constitucionalista', 'SP', SP_DATA_MAGNA),
    state('2027-09-05', 'elevacao_do_amazonas', 'AM', AM_DATA_MAGNA, AM_UNCONFIRMED),
    national('2027-09-07', 'independencia', LEI_662),
    national('2027-10-12', 'nossa_senhora_aparecida', LEI_6802),
    national('2027-11-02', 'finados', LEI_662),
    national('2027-11-15', 'proclamacao_da_republica', LEI_662),
    national('2027-11-20', 'consciencia_negra', LEI_14759),
    national('2027-12-25', 'natal', LEI_662),
  ],
};

const SOURCES = [
  { title: 'Lei 662/1949 (redação da Lei 10.607/2002)', url: 'https://www.planalto.gov.br/ccivil_03/leis/l0662.htm' },
  { title: 'Lei 6.802/1980', url: 'https://www.planalto.gov.br/ccivil_03/leis/l6802.htm' },
  { title: 'Lei 9.093/1995', url: 'https://www.planalto.gov.br/ccivil_03/leis/l9093.htm' },
  { title: 'Lei 14.759/2023', url: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2023/lei/l14759.htm' },
  { title: 'Lei estadual SP 9.497/1997', url: 'https://www.al.sp.gov.br/documentacao/estudos-e-manuais/feriado-9-julho/' },
  { title: 'Lei Promulgada AM 25/1977' },
  { title: 'Lei estadual PR 18.384/2014 (19 December is not a civil holiday)' },
];

export const brHolidays = defineStatutoryDataset<HolidaysContent>(br, {
  key: 'calendar.holidays',
  labelKey: 'huvela.pack.br.calendar.datasets.holidays',
  versions: [
    {
      version: '2026.1',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
      publishedAt: '2026-11-14',
      coverageUntil: '2026-12-31',
      sources: [...SOURCES, { title: 'Portaria MGI 11.460/2025 (feriados nacionais e pontos facultativos de 2026)' }],
      hash: 'sha256:1bfc57149a6188bbfd68e8777b2f3dc6a217b607f46fbc755a3488071d451190',
      content: content2026,
    },
    {
      version: '2027.1',
      validFrom: '2027-01-01',
      validTo: '2027-12-31',
      publishedAt: '2026-11-14',
      coverageUntil: '2027-12-31',
      sources: SOURCES,
      hash: 'sha256:983a7a03ab6031288a242c351ff86418f186126ad5216f43dc3664832e21d480',
      content: content2027,
    },
  ],
});
