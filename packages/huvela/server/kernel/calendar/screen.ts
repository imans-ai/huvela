/**
 * What the Settings page "Calendars" reads: one calendar's year, with every holiday and where it
 * comes from (the pack, with its legal source, or the Organization), the employer's own days, the
 * pack's day kinds (which weekdays are rest days), the coverage of each level of public holidays,
 * and the dataset versions behind it.
 */
import { type DatasetPin, packFor } from '../country';
import { HuvelaError } from '../errors';
import { defineQuery } from '../http';
import type { Id } from '../ids';
import { LocalDate, today } from '../time';
import { type Calendar, type CalendarStale, calendarOfEstablishment, calendarOfLegalEntity, organizationDaysOf, yearOf } from './calendars';
import type { Holiday, KnownYear, YearCoverage } from './domain/calendar';

export interface CalendarYearFound {
  readonly status: 'found';
  readonly year: number;
  readonly calendar: Calendar;
  /** The Country Pack serving the Legal Entity. */
  readonly pack: string;
  /** What each day kind means in the country: its weekly rest days, the holidays that close it, its source. */
  readonly dayKinds: KnownYear['dayKinds'];
  readonly holidays: readonly Holiday[];
  readonly coverage: YearCoverage;
  readonly versions: readonly DatasetPin[];
}

export interface CalendarYearStale extends CalendarStale {
  readonly year: number;
  readonly calendar: Calendar;
  readonly pack: string;
}

export type CalendarYearView
  = | CalendarYearFound
    | CalendarYearStale;

/**
 * A calendar's year: an Establishment's (its jurisdiction read today when the year is this year,
 * else on 1 July of the year) or a Legal Entity's.
 */
export const calendarYear = defineQuery('calendar.year', async (ctx, input: { establishmentId?: Id; legalEntityId?: Id; year: number }): Promise<CalendarYearView> => {
  let calendar: Calendar;
  if (input.establishmentId) {
    const zoned = await calendarOfEstablishment(ctx, { establishmentId: input.establishmentId });
    const now = today(ctx.clock, zoned.timeZone);
    calendar = LocalDate.parts(now).year === input.year
      ? zoned
      : await calendarOfEstablishment(ctx, { establishmentId: input.establishmentId, on: LocalDate.of(input.year, 7, 1) });
  }
  else if (input.legalEntityId) {
    calendar = await calendarOfLegalEntity(ctx, { legalEntityId: input.legalEntityId });
  }
  else {
    throw new HuvelaError('invalid_input', { i18nKey: 'huvela.calendar.errors.scope_required', message: 'calendar: an Establishment or a Legal Entity is required' });
  }
  const pack = packFor(calendar.legalEntity).code;
  const year = yearOf(calendar, input.year, await organizationDaysOf(ctx, calendar));
  if (year.status === 'stale') return { ...year.stale, status: 'stale_dataset', year: input.year, calendar, pack };
  return { status: 'found', year: input.year, calendar, pack, dayKinds: year.dayKinds, holidays: year.holidays, coverage: year.coverage, versions: year.pins };
});
