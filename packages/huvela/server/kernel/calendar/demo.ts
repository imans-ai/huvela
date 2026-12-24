/**
 * The `calendar` kernel module's facts in the shared demo story, for the anchor's year and the
 * next, added through the entry point with deterministic ids:
 *
 * - a municipal holiday on each Brazilian Establishment (the pack ships no municipal holidays);
 * - Christmas Eve observed by Taruvel Indústria e Comércio as a company day off (fictional);
 * - Taruvel Logística's own days (fictional, so the year grid shows them): its founding day as a
 *   company day off, and the Dia do Motorista of its collective agreement moved from 25 July to
 *   the Monday on or after it;
 * - Portugal's holidays as Organization rows, because Portugal is on the `generic` pack: the
 *   mandatory holidays on the Lisbon Legal Entity and Lisbon's municipal holiday on its office.
 *
 * Read by `server/demo/seeds.ts`; never in the production bundle. The municipal citations were not
 * confirmed against the municipal laws and say so.
 */
import type { DemoSeed } from '../../demo';
import { LocalDate } from '../time';
import { addCalendarDay } from '.';

const UNCONFIRMED = 'citação não confirmada';
const PT_LABOUR_CODE = 'Código do Trabalho (Portugal), art. 234.º';

/** Easter Sunday of a Gregorian year (the anonymous Gregorian algorithm). */
function easter(year: number): LocalDate {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return LocalDate.of(year, month, day);
}

/** The Monday on or after a date. */
function mondayFrom(date: LocalDate): LocalDate {
  return LocalDate.addDays(date, (8 - LocalDate.dayOfWeek(date)) % 7);
}

interface DemoDay {
  readonly key: string;
  readonly date: LocalDate;
  readonly label: string;
  readonly source: string | null;
}

function municipalDays(year: number): Record<string, DemoDay> {
  return {
    'establishment:sao-paulo': {
      key: `sao-paulo-anniversary:${year}`,
      date: LocalDate.of(year, 1, 25),
      label: 'Aniversário de São Paulo',
      source: `Lei municipal de São Paulo (${UNCONFIRMED})`,
    },
    'establishment:manaus': {
      key: `manaus-anniversary:${year}`,
      date: LocalDate.of(year, 10, 24),
      label: 'Aniversário de Manaus',
      source: `Lei Orgânica do Município de Manaus, art. 437 (${UNCONFIRMED})`,
    },
    'establishment:curitiba': {
      key: `curitiba-patron:${year}`,
      date: LocalDate.of(year, 9, 8),
      label: 'Nossa Senhora da Luz dos Pinhais',
      source: `Lei municipal de Curitiba (${UNCONFIRMED})`,
    },
  };
}

function portugueseHolidays(year: number): DemoDay[] {
  const sunday = easter(year);
  const fixed = (month: number, day: number, key: string, label: string): DemoDay =>
    ({ key: `pt:${key}:${year}`, date: LocalDate.of(year, month, day), label, source: PT_LABOUR_CODE });
  const moving = (offset: number, key: string, label: string): DemoDay =>
    ({ key: `pt:${key}:${year}`, date: LocalDate.addDays(sunday, offset), label, source: PT_LABOUR_CODE });
  return [
    fixed(1, 1, 'new-year', 'Ano Novo'),
    moving(-2, 'good-friday', 'Sexta-feira Santa'),
    moving(0, 'easter', 'Domingo de Páscoa'),
    fixed(4, 25, 'freedom', 'Dia da Liberdade'),
    fixed(5, 1, 'labour', 'Dia do Trabalhador'),
    moving(60, 'corpus-christi', 'Corpo de Deus'),
    fixed(6, 10, 'portugal', 'Dia de Portugal'),
    fixed(8, 15, 'assumption', 'Assunção de Nossa Senhora'),
    fixed(10, 5, 'republic', 'Implantação da República'),
    fixed(11, 1, 'all-saints', 'Dia de Todos os Santos'),
    fixed(12, 1, 'independence', 'Restauração da Independência'),
    fixed(12, 8, 'immaculate', 'Imaculada Conceição'),
    fixed(12, 25, 'christmas', 'Natal'),
  ];
}

export const demo: DemoSeed = {
  dependsOn: ['structure'],
  async seed(ctx, story) {
    const first = LocalDate.parts(story.anchor).year;
    for (const year of [first, first + 1]) {
      for (const [establishment, day] of Object.entries(municipalDays(year))) {
        await addCalendarDay(ctx, {
          id: story.id(`calendar:${day.key}`),
          establishmentId: story.id(establishment),
          kind: 'public_holiday',
          date: day.date,
          label: day.label,
          source: day.source,
        });
      }
      await addCalendarDay(ctx, {
        id: story.id(`calendar:industria-christmas-eve:${year}`),
        legalEntityId: story.id('legal-entity:taruvel-industria'),
        kind: 'employer_observed',
        date: LocalDate.of(year, 12, 24),
        label: 'Véspera de Natal (folga concedida pela empresa)',
      });
      await addCalendarDay(ctx, {
        id: story.id(`calendar:logistica-founding-day:${year}`),
        legalEntityId: story.id('legal-entity:taruvel-logistica'),
        kind: 'employer_observed',
        date: LocalDate.of(year, 3, 16),
        label: 'Dia da Taruvel Logística (folga de aniversário da empresa)',
      });
      await addCalendarDay(ctx, {
        id: story.id(`calendar:logistica-drivers-day:${year}`),
        legalEntityId: story.id('legal-entity:taruvel-logistica'),
        kind: 'employer_observed',
        date: mondayFrom(LocalDate.of(year, 7, 25)),
        label: 'Dia do Motorista (25 de julho, transferido para a segunda-feira)',
        source: 'Acordo coletivo da Taruvel Logística, cláusula 31 (exemplo fictício)',
      });
      for (const day of portugueseHolidays(year)) {
        await addCalendarDay(ctx, {
          id: story.id(`calendar:${day.key}`),
          legalEntityId: story.id('legal-entity:taruvel-europa'),
          kind: 'public_holiday',
          date: day.date,
          label: day.label,
          source: day.source,
        });
      }
      await addCalendarDay(ctx, {
        id: story.id(`calendar:lisboa-santo-antonio:${year}`),
        establishmentId: story.id('establishment:lisboa'),
        kind: 'public_holiday',
        date: LocalDate.of(year, 6, 13),
        label: 'Santo António (feriado municipal de Lisboa)',
        source: 'Código do Trabalho (Portugal), art. 235.º (feriado municipal da localidade)',
      });
    }
  },
};
