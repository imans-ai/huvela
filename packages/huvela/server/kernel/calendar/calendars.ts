/**
 * Calendars and what is read from them. A calendar is a Legal Entity's, an Establishment's or a
 * relationship's (its place of work on a date, from the employment context). Every reading loads
 * the Organization's days of the calendar once, assembles the years it walks through from the
 * Country Pack's datasets on the fly, and answers with the dataset versions it used and the levels
 * whose holidays are unknown; past the datasets' coverage it answers `stale_dataset`.
 */
import { and, eq, isNull, or } from 'drizzle-orm';
import { type DatasetPin, dataset } from '../country';
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { employmentContext, getEstablishment, getLegalEntity } from '../structure';
import { LocalDate, type TimeZone } from '../time';
import {
  type CalendarReader, type CalendarYear, type CoverageLevel, type DayFacts, type DeadlineRule, type DeadlineStep, type StaleCoverage,
  addBusinessDays as addDays, coverageWarnings, deadline as evaluateDeadline, evaluate, organizationDaysIn, pinsOf,
} from './domain/calendar';
import { type CalendarPlace, type OrganizationDay, assembleYear } from './domain/year';
import { DAY_KINDS_DATASET, type DayKind, type DayKindsContent, HOLIDAYS_DATASET, type HolidaysContent } from './ports';
import { calendarDay } from './schema';

/** Where a calendar applies. Build one with `calendarOfEstablishment`, `calendarOfLegalEntity` or `calendarOfRelationship`. */
export interface Calendar {
  readonly legalEntity: { readonly id: Id; readonly name: string; readonly country: string };
  /** `null` for a Legal Entity's calendar. */
  readonly establishment: { readonly id: Id; readonly name: string } | null;
  /** The jurisdiction whose pack holidays apply: the place of work for a relationship. */
  readonly jurisdiction: { readonly country: string; readonly subdivision: string | null; readonly municipalityCode: string | null };
  readonly timeZone: TimeZone;
  /** A relationship's place of work was unknown on the date, so this is its Legal Entity's calendar. */
  readonly fallback: boolean;
}

/** A level of public holidays unknown in a year the reading walked through. */
export interface CoverageWarning {
  readonly year: number;
  readonly level: CoverageLevel;
}

/** What every successful reading carries besides its answer. */
export interface ReadingBasis {
  readonly status: 'found';
  /** The pack's dataset versions used, for a calculation to pin. */
  readonly versions: readonly DatasetPin[];
  readonly warnings: readonly CoverageWarning[];
}

export interface CalendarStale extends StaleCoverage {
  readonly status: 'stale_dataset';
}

export interface BusinessDayFound extends ReadingBasis, DayFacts {
  readonly dayKind: DayKind;
}

export interface AddBusinessDaysFound extends ReadingBasis {
  readonly date: LocalDate;
  readonly skipped: readonly DayFacts[];
}

export interface DeadlineFound extends ReadingBasis {
  readonly date: LocalDate;
  readonly explanation: DeadlineStep;
  /** The Organization days the deadline passed over, for a calculation to record. */
  readonly organizationDays: readonly string[];
}

export type BusinessDayResult
  = | BusinessDayFound
    | CalendarStale;

export type AddBusinessDaysResult
  = | AddBusinessDaysFound
    | CalendarStale;

export type DeadlineResult
  = | DeadlineFound
    | CalendarStale;

// ---------------------------------------------------------------------------------------------
// Calendars

const refuse = (rule: string, params: Record<string, string> = {}) =>
  new HuvelaError('domain_rule_violated', { i18nKey: `huvela.calendar.errors.${rule}`, params, message: `calendar: ${rule}` });

/** A Legal Entity's calendar: national holidays and the days on the Legal Entity. */
export const calendarOfLegalEntity = defineQuery('calendar.ofLegalEntity', async (ctx, input: { legalEntityId: Id }): Promise<Calendar> => {
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  return {
    legalEntity: { id: entity.id, name: entity.displayName, country: entity.country },
    establishment: null,
    jurisdiction: { country: entity.country, subdivision: null, municipalityCode: null },
    timeZone: entity.timeZone,
    fallback: false,
  };
});

/**
 * An Establishment's calendar, from its jurisdiction on a date (today in its Legal Entity's zone by
 * default): national, its subdivision's and its own days, and the Legal Entity's.
 */
export const calendarOfEstablishment = defineQuery('calendar.ofEstablishment', async (ctx, input: { establishmentId: Id; on?: LocalDate }): Promise<Calendar> => {
  const place = await getEstablishment(ctx, { id: input.establishmentId, on: input.on });
  if (!place.attributes || !place.jurisdiction) throw refuse('establishment_not_open', { openedOn: place.openedOn });
  return {
    legalEntity: { id: place.legalEntityId, name: place.legalEntityName, country: place.country },
    establishment: { id: place.id, name: place.attributes.name },
    jurisdiction: place.jurisdiction,
    timeZone: place.attributes.timeZone,
    fallback: false,
  };
});

/**
 * The calendar of an Employment Relationship on a date: its Establishment's, with the pack holidays
 * of its place of work. When the work setting is unknown, its Legal Entity's, flagged as a fallback.
 */
export const calendarOfRelationship = defineQuery('calendar.ofRelationship', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<Calendar> => {
  const context = await employmentContext(ctx, { relationshipId: input.relationshipId, date: input.date });
  const { legalEntity, establishment, jurisdictions } = context;
  const owner = { id: legalEntity.id, name: legalEntity.displayName, country: legalEntity.country };
  if (establishment === 'unknown' || jurisdictions.placeOfWork === 'unknown') {
    return {
      legalEntity: owner,
      establishment: null,
      jurisdiction: { country: legalEntity.country, subdivision: null, municipalityCode: null },
      timeZone: context.timeZone.zone,
      fallback: true,
    };
  }
  return {
    legalEntity: owner,
    establishment: { id: establishment.id, name: establishment.name },
    jurisdiction: jurisdictions.placeOfWork,
    timeZone: context.timeZone.zone,
    fallback: false,
  };
});

// ---------------------------------------------------------------------------------------------
// Readings

/** The Organization's days of a calendar that are not removed: the Legal Entity's and the Establishment's. */
export async function organizationDaysOf(ctx: OperationContext, calendar: Calendar): Promise<OrganizationDay[]> {
  const establishmentId = calendar.establishment?.id;
  const rows = await ctx.tx.select().from(calendarDay).where(and(
    eq(calendarDay.organizationId, ctx.organization.id),
    eq(calendarDay.legalEntityId, calendar.legalEntity.id),
    isNull(calendarDay.removedAt),
    establishmentId ? or(isNull(calendarDay.establishmentId), eq(calendarDay.establishmentId, establishmentId)) : isNull(calendarDay.establishmentId),
  ));
  return rows.map((row): OrganizationDay => ({
    id: row.id,
    version: row.version,
    date: row.date,
    kind: row.kind,
    on: row.establishmentId ? 'establishment' : 'legal_entity',
    label: row.label,
    source: row.source,
  }));
}

/** One year of a calendar, assembled from the pack's datasets on 1 January and the given days. */
export function yearOf(calendar: Calendar, year: number, days: readonly OrganizationDay[]): CalendarYear {
  const on = LocalDate.of(year, 1, 1);
  const place: CalendarPlace = {
    subdivision: calendar.jurisdiction.subdivision,
    municipalityCode: calendar.jurisdiction.municipalityCode,
    establishment: calendar.establishment !== null,
  };
  return assembleYear({
    year,
    place,
    dayKinds: dataset<DayKindsContent>(calendar.legalEntity, DAY_KINDS_DATASET, on),
    holidays: dataset<HolidaysContent>(calendar.legalEntity, HOLIDAYS_DATASET, on),
    organizationDays: days,
  });
}

interface Reading<T> extends ReadingBasis {
  readonly value: T;
}

async function read<T>(ctx: OperationContext, calendar: Calendar, reading: (reader: CalendarReader) => T): Promise<Reading<T> | CalendarStale> {
  const days = await organizationDaysOf(ctx, calendar);
  const years = new Map<number, CalendarYear>();
  const source = (year: number) => {
    const known = years.get(year) ?? yearOf(calendar, year, days);
    years.set(year, known);
    return known;
  };
  const result = evaluate(source, reading);
  if (result.status === 'stale_dataset') return result;
  return { status: 'found', value: result.value, versions: pinsOf(result.years), warnings: coverageWarnings(result.years) };
}

/** Whether a date is a business day of a calendar for a day kind, and why not. */
export const isBusinessDay = defineQuery('calendar.isBusinessDay', async (ctx, input: { calendar: Calendar; date: LocalDate; dayKind: DayKind }): Promise<BusinessDayResult> => {
  const result = await read(ctx, input.calendar, reader => reader.day(input.date, input.dayKind));
  if (result.status !== 'found') return result;
  const { value, ...basis } = result;
  return { ...basis, ...value, dayKind: input.dayKind };
});

/** A number of business days of a kind after (negative: before) a date, not counting the date itself. */
export const addBusinessDays = defineQuery('calendar.addBusinessDays', async (ctx, input: { calendar: Calendar; from: LocalDate; days: number; dayKind: DayKind }): Promise<AddBusinessDaysResult> => {
  const result = await read(ctx, input.calendar, reader => addDays(reader, input.from, input.days, input.dayKind));
  if (result.status !== 'found') return result;
  const { value, ...basis } = result;
  return { ...basis, date: value.date, skipped: value.skipped };
});

/** A deadline from a rule and an anchor date, with its explanation and the versions used. */
export const deadline = defineQuery('calendar.deadline', async (ctx, input: { calendar: Calendar; rule: DeadlineRule; anchor: LocalDate }): Promise<DeadlineResult> => {
  const result = await read(ctx, input.calendar, reader => evaluateDeadline(reader, input.rule, input.anchor));
  if (result.status !== 'found') return result;
  const { value, ...basis } = result;
  return { ...basis, date: value.date, explanation: value, organizationDays: organizationDaysIn(value) };
});
