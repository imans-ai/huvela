/**
 * The pure rules of an employment context (ADR 0004): which time zone a relationship's dates are
 * read in, and which jurisdiction is the place of work. Nothing here guesses: a work setting the
 * people area does not know stays `unknown`, and only the time zone falls back, flagged.
 */
import type { TimeZone } from '../../time';

/** The work setting holds no row for the date (before an imported relationship's cutover). */
export type Unknown = 'unknown';
/** The relationship has no Work Location on the date. */
export type NoWorkLocation = 'none';

/** Where a record's law comes from: a country, and inside it a subdivision (a state) and a municipality. */
export interface Jurisdiction {
  /** ISO 3166-1 alpha-2. */
  readonly country: string;
  /** The state or region code (`SP`), as the country's pack reads it. */
  readonly subdivision: string | null;
  /** The municipality code of the country's official list, when the pack knows one. */
  readonly municipalityCode: string | null;
}

export type TimeZoneSource = 'work_location' | 'establishment' | 'legal_entity';

export interface ResolvedTimeZone {
  readonly zone: TimeZone;
  readonly source: TimeZoneSource;
  /** The work setting is unknown, so the Legal Entity's zone is used without knowing it is right. */
  readonly fallback: boolean;
}

/**
 * The time zone to use: the Work Location's, else the Establishment's, else the Legal Entity's.
 * A `null` zone means the record has none of its own.
 */
export function resolveTimeZone(input: {
  readonly legalEntity: TimeZone;
  readonly establishment: TimeZone | null | Unknown;
  readonly workLocation: TimeZone | null | NoWorkLocation | Unknown;
}): ResolvedTimeZone {
  const unknown = input.establishment === 'unknown' || input.workLocation === 'unknown';
  if (!unknown && input.workLocation !== null && input.workLocation !== 'none') {
    return { zone: input.workLocation as TimeZone, source: 'work_location', fallback: false };
  }
  if (!unknown && input.establishment !== null) {
    return { zone: input.establishment as TimeZone, source: 'establishment', fallback: false };
  }
  return { zone: input.legalEntity, source: 'legal_entity', fallback: unknown };
}

export interface ResolvedJurisdictions {
  readonly legalEntity: Jurisdiction;
  readonly establishment: Jurisdiction | Unknown;
  /** `null` when the Work Location has no jurisdiction of its own (remote work with no address). */
  readonly workLocation: Jurisdiction | null | NoWorkLocation | Unknown;
  /** Where the work is done: the Work Location's jurisdiction, else the Establishment's. */
  readonly placeOfWork: Jurisdiction | Unknown;
}

/**
 * The jurisdictions of a context. The Country Pack decides which one a rule uses; this only says
 * what each record's is, and where the work is done.
 */
export function resolveJurisdictions(input: {
  readonly legalEntity: { readonly country: string };
  readonly establishment: Jurisdiction | Unknown;
  readonly workLocation: Jurisdiction | null | NoWorkLocation | Unknown;
}): ResolvedJurisdictions {
  const { establishment, workLocation } = input;
  const unknown = establishment === 'unknown' || workLocation === 'unknown';
  let placeOfWork: Jurisdiction | Unknown = 'unknown';
  if (!unknown) placeOfWork = workLocation !== null && workLocation !== 'none' ? workLocation as Jurisdiction : establishment as Jurisdiction;
  return {
    legalEntity: { country: input.legalEntity.country, subdivision: null, municipalityCode: null },
    establishment,
    workLocation,
    placeOfWork,
  };
}
