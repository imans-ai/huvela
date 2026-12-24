/**
 * The one question every other module asks the structure module: "what is the employment context of
 * this relationship on this date" (ADR 0004). The Legal Entity comes from the relationship; the
 * work setting (Establishment, Work Location, arrangement) from the people port, which may answer
 * `unknown`. Nothing is guessed: unknown elements stay unknown and only the time zone falls back to
 * the Legal Entity's, flagged.
 */
import { packFor } from '../country';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { UNKNOWN, type WorkArrangement, people } from '../people-port';
import type { LocalDate, TimeZone } from '../time';
import {
  type Jurisdiction, type ResolvedJurisdictions, type ResolvedTimeZone, resolveJurisdictions, resolveTimeZone,
} from './domain/context';
import { attributesOn, findEstablishment } from './establishments';
import { findLegalEntity } from './legal-entities';
import { notFound, refuse } from './rules';
import type { Address } from './schema';
import { findWorkLocation, workLocationJurisdiction } from './work-locations';

export type { Jurisdiction, ResolvedJurisdictions, ResolvedTimeZone, TimeZoneSource } from './domain/context';

export interface LegalEntityFacts {
  readonly id: Id;
  readonly legalName: string;
  readonly displayName: string;
  /** ISO 3166-1 alpha-2: the country lookups of the `country` module take this record. */
  readonly country: string;
  readonly pack: string;
  readonly currency: string;
  readonly timeZone: TimeZone;
}

export interface EstablishmentFacts {
  readonly id: Id;
  readonly registrationKind: string;
  readonly registrationNumber: string;
  readonly headOffice: boolean;
  readonly name: string;
  readonly address: Address | null;
  readonly timeZone: TimeZone;
  readonly jurisdiction: Jurisdiction;
}

export interface WorkLocationFacts {
  readonly id: Id;
  readonly kind: string;
  readonly name: string;
  readonly timeZone: TimeZone | null;
  readonly jurisdiction: Jurisdiction | null;
}

export interface EmploymentContext {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  /** Always known: a relationship belongs to one Legal Entity for its whole life. */
  readonly legalEntity: LegalEntityFacts;
  /** `unknown` when the work setting holds no row for the date, or the Establishment had not opened. */
  readonly establishment: EstablishmentFacts | 'unknown';
  /** `null` when the relationship has no Work Location on the date. */
  readonly workLocation: WorkLocationFacts | null | 'unknown';
  readonly arrangement: WorkArrangement | 'unknown';
  readonly jurisdictions: ResolvedJurisdictions;
  /** The zone to read the relationship's dates in, where it came from, and whether it is a fallback. */
  readonly timeZone: ResolvedTimeZone;
}

/**
 * The employment context of a relationship on a date. A relationship that does not exist is
 * `not_found`; one not in force on the date is refused (`not_in_force`); a work setting whose
 * Establishment belongs to another Legal Entity, or whose Work Location belongs to another
 * Establishment, is refused rather than used.
 */
export const employmentContext = defineQuery('structure.employmentContext', (ctx, input: { relationshipId: Id; date: LocalDate }) =>
  employmentContextReader(ctx)(input));

/** Shares structure reads over one calculation, without reusing dated facts on a different date. */
export function employmentContextReader(ctx: OperationContext): (input: { relationshipId: Id; date: LocalDate }) => Promise<EmploymentContext> {
  const port = people(ctx);
  const employment = memo((id: Id) => port.employment(ctx, { relationshipId: id }));
  const entities = memo((id: Id) => findLegalEntity(ctx, id));
  const establishments = memo((id: Id) => findEstablishment(ctx, id));
  const attributes = memo((id: Id, date: LocalDate) => attributesOn(ctx, id, date));
  const locations = memo((id: Id, establishmentId: Id) => workLocationFacts(ctx, id, establishmentId));
  return async (input) => {
    const facts = await employment(input.relationshipId);
    if (!facts) throw notFound('employment_relationship');
    const entity = await entities(facts.legalEntityId);
    const legalEntity: LegalEntityFacts = {
      id: entity.id,
      legalName: entity.legalName,
      displayName: entity.tradeName ?? entity.legalName,
      country: entity.country,
      pack: packFor(entity).code,
      currency: entity.currency,
      timeZone: entity.timeZone,
    };
    const setting = await port.workSetting(ctx, { relationshipId: input.relationshipId, on: input.date });
    if (setting === null) throw refuse('domain_rule_violated', 'not_in_force', null, { date: input.date });

    let establishment: EstablishmentFacts | 'unknown' = UNKNOWN;
    let workLocation: WorkLocationFacts | null | 'unknown' = UNKNOWN;
    let arrangement: WorkArrangement | 'unknown' = UNKNOWN;
    if (setting !== UNKNOWN) {
      const row = await establishments(setting.establishmentId);
      if (row.legalEntityId !== entity.id) throw refuse('domain_rule_violated', 'establishment_of_another_legal_entity', ['establishmentId']);
      establishment = describeEstablishment(row, entity.country, await attributes(row.id, input.date));
      workLocation = setting.workLocationId ? await locations(setting.workLocationId, setting.establishmentId) : null;
      arrangement = setting.arrangement;
    }
    const known = <T>(value: T | 'unknown', read: (item: T) => unknown) => (value === UNKNOWN ? UNKNOWN : read(value));
    return {
      relationshipId: input.relationshipId,
      date: input.date,
      legalEntity,
      establishment,
      workLocation,
      arrangement,
      jurisdictions: resolveJurisdictions({
        legalEntity,
        establishment: known(establishment, item => item.jurisdiction) as Jurisdiction | 'unknown',
        workLocation: known(workLocation, item => (item === null ? 'none' : item.jurisdiction)) as Jurisdiction | null | 'none' | 'unknown',
      }),
      timeZone: resolveTimeZone({
        legalEntity: entity.timeZone,
        establishment: known(establishment, item => item.timeZone) as TimeZone | 'unknown',
        workLocation: known(workLocation, item => (item === null ? 'none' : item.timeZone)) as TimeZone | null | 'none' | 'unknown',
      }),
    };
  };
}

function memo<A extends string[], T>(read: (...keys: A) => Promise<T>): (...keys: A) => Promise<T> {
  const cache = new Map<string, Promise<T>>();
  return (...keys) => {
    const key = JSON.stringify(keys);
    const found = cache.get(key);
    if (found) return found;
    const pending = read(...keys);
    cache.set(key, pending);
    return pending;
  };
}

async function establishmentFacts(ctx: OperationContext, id: Id, legalEntityId: Id, on: LocalDate): Promise<EstablishmentFacts | 'unknown'> {
  const row = await findEstablishment(ctx, id);
  if (row.legalEntityId !== legalEntityId) throw refuse('domain_rule_violated', 'establishment_of_another_legal_entity', ['establishmentId']);
  const entity = await findLegalEntity(ctx, legalEntityId);
  return describeEstablishment(row, entity.country, await attributesOn(ctx, id, on));
}

function describeEstablishment(row: Awaited<ReturnType<typeof findEstablishment>>, country: string, attributes: Awaited<ReturnType<typeof attributesOn>>): EstablishmentFacts | 'unknown' {
  if (!attributes) return UNKNOWN;
  return {
    id: row.id,
    registrationKind: row.registrationKind,
    registrationNumber: row.registrationNumber,
    headOffice: row.headOffice,
    name: attributes.name,
    address: attributes.address,
    timeZone: attributes.timeZone,
    jurisdiction: { country, subdivision: attributes.subdivision, municipalityCode: attributes.municipalityCode },
  };
}

async function workLocationFacts(ctx: OperationContext, id: Id, establishmentId: Id): Promise<WorkLocationFacts> {
  const row = await findWorkLocation(ctx, id);
  if (row.establishmentId !== null && row.establishmentId !== establishmentId) {
    throw refuse('domain_rule_violated', 'work_location_of_another_establishment', ['workLocationId']);
  }
  return { id: row.id, kind: row.kind, name: row.name, timeZone: row.timeZone, jurisdiction: workLocationJurisdiction(row) };
}

/**
 * Checks that a work setting can be recorded for a relationship of a Legal Entity on a date: the
 * Establishment is one of that Legal Entity's and open, and the Work Location, if any, is in use
 * and not another Establishment's. For the people area, before it writes the work setting.
 */
export const checkWorkSetting = defineQuery('structure.checkWorkSetting', async (ctx, input: { legalEntityId: Id; establishmentId: Id; workLocationId?: Id | null; on: LocalDate }): Promise<void> => {
  const row = await findEstablishment(ctx, input.establishmentId);
  if (row.legalEntityId !== input.legalEntityId) throw refuse('domain_rule_violated', 'establishment_of_another_legal_entity', ['establishmentId']);
  if (input.on < row.openedOn || (row.deactivatedOn !== null && input.on >= row.deactivatedOn)) {
    throw refuse('domain_rule_violated', 'establishment_inactive', ['establishmentId']);
  }
  if (input.workLocationId) {
    const place = await workLocationFacts(ctx, input.workLocationId, input.establishmentId);
    const placeRow = await findWorkLocation(ctx, place.id);
    if (placeRow.deactivatedOn !== null && input.on >= placeRow.deactivatedOn) throw refuse('domain_rule_violated', 'work_location_inactive', ['workLocationId']);
  }
});

/**
 * The time zone of a place on a date by the same rule as an employment context: the Work Location's,
 * else the Establishment's, else the Legal Entity's. For modules that know the place but not a
 * relationship (the calendar of an Establishment, a Legal Entity's scheduled work).
 */
export const timeZoneFor = defineQuery('structure.timeZoneFor', async (ctx, input: { legalEntityId: Id; establishmentId?: Id | null; workLocationId?: Id | null; on: LocalDate }): Promise<ResolvedTimeZone> => {
  const entity = await findLegalEntity(ctx, input.legalEntityId);
  let establishmentZone: TimeZone | null = null;
  if (input.establishmentId) {
    const facts = await establishmentFacts(ctx, input.establishmentId, entity.id, input.on);
    establishmentZone = facts === UNKNOWN ? null : facts.timeZone;
  }
  let workLocationZone: TimeZone | null | 'none' = 'none';
  if (input.workLocationId) workLocationZone = (await findWorkLocation(ctx, input.workLocationId)).timeZone;
  return resolveTimeZone({ legalEntity: entity.timeZone, establishment: establishmentZone, workLocation: workLocationZone });
});
