/**
 * What a Country Pack ships for the calendar (ADR 0005): two Statutory Datasets with the same keys
 * in every pack, in the shapes below. Packs import this file and nothing else of the module.
 *
 * - `calendar.day-kinds`: what each day kind means in the country. The day kinds are a closed list
 *   of purposes (`labour`, `banking`) that core code names; the pack says which weekdays are rest
 *   days and which holidays close the day for that purpose. There is no single notion of business
 *   day: a Saturday is a labour business day in Brazil and not a banking one.
 * - `calendar.holidays`: national and subdivision holidays, each with its legal source, and the
 *   coverage the version vouches for (which subdivisions and municipalities it lists completely).
 *   A pack without this dataset ships no public holiday: the Organization adds them.
 *
 * Municipal holidays a pack does not cover and days the employer observes are Organization rows.
 */
import type { DayOfWeek } from '../time';
import type { HolidayScope } from './domain/kinds';

export const DAY_KINDS_DATASET = 'calendar.day-kinds';
export const HOLIDAYS_DATASET = 'calendar.holidays';

export { DAY_KINDS, HOLIDAY_SCOPES } from './domain/kinds';
export type { DayKind, HolidayScope } from './domain/kinds';

/**
 * One day kind as a pack defines it. The dataset shapes are type aliases, not interfaces, so that
 * they are JSON values a dataset file can hold.
 */
export type DayKindDefinition = {
  /** ISO weekdays (1 Monday … 7 Sunday) that are never business days of this kind. */
  readonly restDays: readonly DayOfWeek[];
  /** The holidays that make a day not a business day of this kind. */
  readonly closedBy: readonly HolidayScope[];
  /** The legal source of the definition. */
  readonly source: string;
};

/** The content of `calendar.day-kinds`: one definition per day kind. */
export type DayKindsContent = {
  readonly [kind: string]: DayKindDefinition;
};

/** A holiday of a pack's dataset. */
export type PackHoliday = {
  readonly date: string;
  /** The pack's code of the holiday; its name is the copy at `<labelPrefix>.<code>`. */
  readonly code: string;
  readonly scope: 'national' | 'subdivision';
  /** The subdivision code (`SP`) of a subdivision holiday; `null` for a national one. */
  readonly subdivision: string | null;
  /** The law or act that makes the day a holiday. */
  readonly source: string;
  /** What could not be confirmed about the date or its source, shown with the holiday; else `null`. */
  readonly unconfirmed: string | null;
};

/** The content of `calendar.holidays`. */
export type HolidaysContent = {
  /** Copy prefix of the holidays' names (`huvela.pack.br.calendar.holidays`). */
  readonly labelPrefix: string;
  readonly coverage: {
    /** Whether the version lists every national holiday of its period. */
    readonly national: boolean;
    /** Subdivisions whose holidays the version lists completely (some may have none). */
    readonly subdivisions: readonly string[];
    /** Municipality codes whose holidays the version lists completely. */
    readonly municipalities: readonly string[];
  };
  readonly holidays: readonly PackHoliday[];
};
