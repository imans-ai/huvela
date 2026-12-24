/**
 * One year of a calendar, assembled from what the Country Pack ships and what the Organization
 * entered: the pack's day kinds, the national holidays and those of the place's subdivision, the
 * Organization's days on the Legal Entity and on the Establishment, and how completely each level
 * of public holidays is known that year.
 */
import type { DatasetPin, DatasetResult } from '../../country';
import { HuvelaError } from '../../errors';
import { LocalDate } from '../../time';
import type { DayKindDefinition, DayKindsContent, HolidaysContent } from '../ports';
import type { CalendarYear, CoverageStatus, Holiday, YearCoverage } from './calendar';
import { DAY_KINDS, type DayKind } from './kinds';

/** The kinds of day an Organization adds. */
export const ORGANIZATION_DAY_KINDS = ['public_holiday', 'employer_observed'] as const;
export type OrganizationDayKind = (typeof ORGANIZATION_DAY_KINDS)[number];

/** An Organization day as stored. */
export interface OrganizationDay {
  readonly id: string;
  readonly version: number;
  readonly date: LocalDate;
  readonly kind: OrganizationDayKind;
  /** On the whole Legal Entity, or on one Establishment. */
  readonly on: 'legal_entity' | 'establishment';
  readonly label: string;
  readonly source: string | null;
}

/** Where a calendar applies: the jurisdiction of its pack holidays and whether it is an Establishment's. */
export interface CalendarPlace {
  readonly subdivision: string | null;
  readonly municipalityCode: string | null;
  readonly establishment: boolean;
}

export interface YearInputs {
  readonly year: number;
  readonly place: CalendarPlace;
  readonly dayKinds: DatasetResult<DayKindsContent>;
  readonly holidays: DatasetResult<HolidaysContent>;
  /** The Organization's days that apply to the calendar (any year; others are ignored). */
  readonly organizationDays: readonly OrganizationDay[];
}

const yearOf = (date: LocalDate) => LocalDate.parts(date).year;

/**
 * The scope an Organization day takes: an employer-observed day is the employer's; a public holiday
 * on the Legal Entity counts as national, on an Establishment as municipal (in a country whose pack
 * ships state holidays, the days an Organization adds are its municipalities').
 */
function scopeOf(day: OrganizationDay): Holiday['scope'] {
  if (day.kind === 'employer_observed') return 'employer';
  return day.on === 'legal_entity' ? 'national' : 'municipal';
}

function dayKindsOf(content: DayKindsContent): Readonly<Record<DayKind, DayKindDefinition>> {
  const entries = DAY_KINDS.map((kind) => {
    const definition = content[kind];
    if (!definition) throw new HuvelaError('unsupported', { message: `calendar: the pack does not define the day kind ${kind}`, params: { dayKind: kind } });
    return [kind, definition] as const;
  });
  return Object.fromEntries(entries) as Record<DayKind, DayKindDefinition>;
}

/** Assembles a year; `stale` when a dataset's coverage ended before the year starts. */
export function assembleYear(inputs: YearInputs): CalendarYear {
  const { year, place, dayKinds, holidays } = inputs;
  for (const result of [holidays, dayKinds]) {
    if (result.status === 'stale_dataset') {
      return { status: 'stale', year, stale: { key: result.key, pack: result.pack, release: result.release, coverageUntil: result.coverageUntil } };
    }
  }
  if (dayKinds.status !== 'found') {
    throw new HuvelaError('unsupported', { message: `calendar: pack ${dayKinds.pack} ships no day kinds for ${year}`, params: { pack: dayKinds.pack } });
  }
  const pins: DatasetPin[] = [dayKinds.pin];
  const subdivision = place.subdivision?.toUpperCase() ?? null;
  const shipped: Holiday[] = [];
  let packCoverage: HolidaysContent['coverage'] | null = null;
  if (holidays.status === 'found') {
    pins.push(holidays.pin);
    packCoverage = holidays.content.coverage;
    for (const entry of holidays.content.holidays) {
      const date = LocalDate.parse(entry.date);
      if (yearOf(date) !== year) continue;
      if (entry.scope === 'subdivision' && entry.subdivision?.toUpperCase() !== subdivision) continue;
      shipped.push({
        date,
        scope: entry.scope,
        origin: 'pack',
        name: { key: `${holidays.content.labelPrefix}.${entry.code}` },
        source: entry.source,
        unconfirmed: entry.unconfirmed,
        day: null,
      });
    }
  }
  const own = inputs.organizationDays
    .filter(day => yearOf(day.date) === year)
    .filter(day => place.establishment || day.on === 'legal_entity')
    .map((day): Holiday => ({
      date: day.date,
      scope: scopeOf(day),
      origin: 'organization',
      name: { text: day.label },
      source: day.source,
      unconfirmed: null,
      day: { id: day.id, version: day.version },
    }));
  const publicDays = own.filter(day => day.scope !== 'employer');
  const entered = (on: readonly Holiday[]): CoverageStatus => (on.length > 0 ? 'organization' : 'unknown');
  const onEstablishment = publicDays.filter(day => day.scope === 'municipal');

  let subdivisionStatus: CoverageStatus = 'not_applicable';
  if (subdivision !== null) {
    subdivisionStatus = packCoverage?.subdivisions.map(code => code.toUpperCase()).includes(subdivision) ? 'pack' : entered(onEstablishment);
  }
  let municipalStatus: CoverageStatus = 'not_applicable';
  if (place.establishment) {
    const covered = place.municipalityCode !== null && packCoverage?.municipalities.includes(place.municipalityCode);
    municipalStatus = covered ? 'pack' : entered(onEstablishment);
  }
  const coverage: YearCoverage = {
    national: packCoverage?.national ? 'pack' : entered(publicDays),
    subdivision: subdivisionStatus,
    municipal: municipalStatus,
  };
  const all = [...shipped, ...own].sort((a, b) => a.date.localeCompare(b.date) || Number(a.origin === 'organization') - Number(b.origin === 'organization'));
  return { status: 'known', year, dayKinds: dayKindsOf(dayKinds.content), holidays: all, coverage, pins };
}
