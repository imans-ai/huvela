/**
 * The stable reads later areas bind to: `status`, `traits`, `facts`, the `activeOn` predicate, the
 * relationships of a Person and their roles, each with a batched form, each fact possibly `unknown`
 * or `not_applicable`.
 *
 * These are the facts another module's entry point needs about a relationship it already decided
 * access for (its own subject): they run no access projection and are never served by a route as
 * they are. Screens read through `employmentOf`, which goes through the access module.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { EmploymentFacts } from '../../../../kernel/people-port';
import { getLegalEntity } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { civilIdentityOn } from '../../identity/persons/civil-identity';
import { peopleCivilIdentity, peoplePerson } from '../../identity/persons/schema';
import { type ComputedStatus, type RecordState, statusOn } from './domain/status';
import { type RelationshipKind, type RelationshipTraits, resolveTraits } from './domain/traits';
import { notFound } from './errors';
import { CONTRACT_TERMS_GROUP, type ContractTermsFact, STATUS_GROUP } from './fact-groups';
import { type AbsenceRef, type FactReading, type PersonRole, absenceOverlays, factGroup, registeredFactGroups, roleContributorList } from './ports';
import { peopleRelationship } from './schema';
import { categoriesOf, relationshipPortFor } from './serving';

type Row = typeof peopleRelationship.$inferSelect;

/** For a caller that already decided access to its relationship. Never serves the birth date. */
export const under18On = defineQuery('people.under18On', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<boolean | 'unknown'> => {
  const date = LocalDate.parse(input.date);
  const [row] = await ctx.tx.select({ birthDate: peopleCivilIdentity.birthDate }).from(peopleRelationship)
    .innerJoin(peoplePerson, and(eq(peoplePerson.organizationId, peopleRelationship.organizationId), eq(peoplePerson.id, peopleRelationship.personId)))
    .innerJoin(peopleCivilIdentity, civilIdentityOn(date))
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, input.relationshipId)))
    .limit(1);
  if (!row?.birthDate || LocalDate.isBefore(date, row.birthDate)) return 'unknown';
  return LocalDate.isBefore(date, LocalDate.addMonths(row.birthDate, 18 * 12));
});

async function rowsOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, Row>> {
  if (ids.length === 0) return new Map();
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...new Set(ids)])));
  return new Map(rows.map(row => [row.id, row]));
}

// ---------------------------------------------------------------------------------------------
// status

export interface RelationshipStatus extends ComputedStatus {
  readonly relationshipId: Id;
  readonly recordState: RecordState;
  /**
   * The whole-day absence on the date, from the absence overlay as it answers this viewer, with no
   * reason beyond the overlay's label; `null` when present, away for part of the day only, not
   * active, or before an overlay is registered.
   */
  readonly away: AbsenceRef | null;
}

/** Only the reference's own fields go on, whatever else an overlay's object carries. */
const absenceRef = (ref: AbsenceRef): AbsenceRef => ({
  id: ref.id,
  from: ref.from,
  to: ref.to,
  toIsEstimate: ref.toIsEstimate,
  coverage: ref.coverage,
  label: ref.label,
});

/** The status of many relationships on a date; unknown ids are left out. */
export const statuses = defineQuery('people.relationshipStatuses', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, RelationshipStatus>> => {
  const date = LocalDate.parse(input.date);
  const rows = await rowsOf(ctx, input.relationshipIds);
  const ids = [...rows.keys()];
  const readings = await factGroup(STATUS_GROUP)!.read(ctx, { relationshipIds: ids, date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) });
  const away = new Map<Id, AbsenceRef>();
  for (const overlay of absenceOverlays()) {
    if (ids.length === 0) break;
    for (const [id, absence] of await overlay.away(ctx, { relationshipIds: ids, date })) {
      if (absence.coverage === 'full_day' && !away.has(id)) away.set(id, absenceRef(absence));
    }
  }
  const out = new Map<Id, RelationshipStatus>();
  for (const row of rows.values()) {
    const reading = readings.get(row.id);
    const computed = statusOn({
      recordState: row.recordState,
      start: row.startDate,
      reading: reading?.state === 'known' ? { state: 'known', value: (reading.value as { status: 'active' | 'ended' }).status, from: reading.from, to: reading.to } : { state: 'unknown', knownFrom: null },
      cancelledOn: row.cancelledAt ? LocalDate.parse(row.cancelledAt.slice(0, 10)) : null,
    });
    out.set(row.id, { ...computed, relationshipId: row.id, recordState: row.recordState, away: computed.state === 'active' ? away.get(row.id) ?? null : null });
  }
  return out;
});

/** The status of one relationship on a date: `pre_hire`, `active`, `ended` or `cancelled`, with its dates and an optional absence. */
export const status = defineQuery('people.relationshipStatus', async (ctx, input: { relationshipId: Id; date: LocalDate; asKnownAt?: Instant }): Promise<RelationshipStatus> => {
  const found = (await statuses(ctx, { relationshipIds: [input.relationshipId], date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) })).get(input.relationshipId);
  if (!found) throw notFound('employment_relationship');
  return found;
});

/**
 * "Active on D" as a condition on a column of relationship ids: confirmed, started on or before D
 * and not ended before D. A person on leave is active. Read from the projected dates the status
 * Timeline keeps in step, so it costs one indexed lookup.
 */
export function activeOn(ctx: OperationContext, input: { date: LocalDate; column: AnyPgColumn }): SQL {
  return sql`exists (select 1 from ${peopleRelationship} as "active_on"
    where "active_on"."organization_id" = ${ctx.organization.id} and "active_on"."id" = ${input.column}
      and "active_on"."record_state" = 'confirmed' and "active_on"."start_date" <= ${input.date}
      and ("active_on"."end_date" is null or "active_on"."end_date" >= ${input.date}))`;
}

// ---------------------------------------------------------------------------------------------
// traits

export interface TraitsView extends RelationshipTraits {
  readonly relationshipId: Id;
  readonly kind: RelationshipKind;
  /** The Worker Category's code on the date; the kind's default before the contract terms are known. */
  readonly category: string;
}

/** The traits of many relationships on a date: the kind's defaults narrowed by the category in force. */
export const traitsMany = defineQuery('people.relationshipTraitsMany', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, TraitsView>> => {
  const date = LocalDate.parse(input.date);
  const rows = await rowsOf(ctx, input.relationshipIds);
  const terms = await factGroup(CONTRACT_TERMS_GROUP)!.read(ctx, { relationshipIds: [...rows.keys()], date });
  const countries = new Map<Id, string>();
  const out = new Map<Id, TraitsView>();
  for (const row of rows.values()) {
    if (!countries.has(row.legalEntityId)) countries.set(row.legalEntityId, (await getLegalEntity(ctx, { id: row.legalEntityId })).country);
    const { port } = relationshipPortFor(countries.get(row.legalEntityId)!, date);
    const reading = terms.get(row.id);
    const code = reading?.state === 'known' ? (reading.value as ContractTermsFact).workerCategory : null;
    const offered = categoriesOf(port, row.kind, date);
    const category = offered.find(item => item.code === code) ?? offered[0];
    out.set(row.id, { relationshipId: row.id, kind: row.kind, category: category?.code ?? code ?? row.kind, ...resolveTraits(row.kind, category?.narrows ?? {}) });
  }
  return out;
});

/** The traits of one relationship on a date. Other areas read these and never branch on kind or category. */
export const traits = defineQuery('people.relationshipTraits', async (ctx, input: { relationshipId: Id; date: LocalDate }): Promise<TraitsView> => {
  const found = (await traitsMany(ctx, { relationshipIds: [input.relationshipId], date: input.date })).get(input.relationshipId);
  if (!found) throw notFound('employment_relationship');
  return found;
});

// ---------------------------------------------------------------------------------------------
// facts

export interface FactsView {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly registrationNumber: string | null;
  /** Each group asked for (default: every registered group), as read on the date. */
  readonly groups: Readonly<Record<string, FactReading>>;
  /** The row of each known group, for a Movement's "based on" and a Period Lock. */
  readonly revisions: Readonly<Record<string, Id | null>>;
}

/**
 * The facts of many relationships on a date (optionally as known at an instant): the Person, the
 * Legal Entity, the Registration Number and the fact groups asked for, each `known`, `unknown` or
 * `not_applicable` (the traits do not call for it). A closing area may lock a period with the
 * readings it used.
 */
export const factsMany = defineQuery('people.relationshipFactsMany', async (ctx, input: { relationshipIds: readonly Id[]; date: LocalDate; groups?: readonly string[]; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, FactsView>> => {
  const date = LocalDate.parse(input.date);
  const rows = await rowsOf(ctx, input.relationshipIds);
  const ids = [...rows.keys()];
  const groups = registeredFactGroups().filter(group => !input.groups || input.groups.includes(group.id));
  const traitsOf = await traitsMany(ctx, { relationshipIds: ids, date });
  const readings = new Map<string, ReadonlyMap<Id, FactReading>>();
  for (const group of groups) readings.set(group.id, await group.read(ctx, { relationshipIds: ids, date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) }));
  const out = new Map<Id, FactsView>();
  for (const row of rows.values()) {
    const groupsOf: Record<string, FactReading> = {};
    const revisions: Record<string, Id | null> = {};
    for (const group of groups) {
      const calledFor = group.calledFor ? group.calledFor(traitsOf.get(row.id)!) : true;
      const reading: FactReading = calledFor ? readings.get(group.id)?.get(row.id) ?? { state: 'not_applicable' } : { state: 'not_applicable' };
      groupsOf[group.id] = reading;
      revisions[group.id] = reading.state === 'known' ? reading.id : null;
    }
    out.set(row.id, { relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, kind: row.kind, registrationNumber: row.registrationNumber, groups: groupsOf, revisions });
  }
  return out;
});

/** The facts of one relationship on a date. */
export const facts = defineQuery('people.relationshipFacts', async (ctx, input: { relationshipId: Id; date: LocalDate; groups?: readonly string[]; asKnownAt?: Instant }): Promise<FactsView> => {
  const found = (await factsMany(ctx, { ...input, relationshipIds: [input.relationshipId] })).get(input.relationshipId);
  if (!found) throw notFound('employment_relationship');
  return found;
});

// ---------------------------------------------------------------------------------------------
// relationships and roles of a Person

export interface PersonRelationship {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly recordState: RecordState;
  readonly registrationNumber: string | null;
  readonly start: LocalDate;
  readonly end: LocalDate | null;
}

/** Every relationship of a Person, current and ended, oldest first. */
export const relationshipsOf = defineQuery('people.relationshipsOf', async (ctx, input: { personId: Id }): Promise<readonly PersonRelationship[]> => {
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, input.personId)))
    .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id));
  return rows.map(row => ({ id: row.id, legalEntityId: row.legalEntityId, kind: row.kind, recordState: row.recordState, registrationNumber: row.registrationNumber, start: row.startDate, end: row.endDate }));
});

/**
 * The roles of Persons on a date, derived and never stored (ADR 0014 item 1): `worker` with a
 * relationship active or about to start, `former_worker` with only ended ones, and what the
 * registered role contributors say (recruiting: `candidate`).
 */
export const rolesMany = defineQuery('people.rolesMany', async (ctx, input: { personIds: readonly Id[]; date: LocalDate }): Promise<ReadonlyMap<Id, readonly PersonRole[]>> => {
  const date = LocalDate.parse(input.date);
  const ids = [...new Set(input.personIds)];
  const out = new Map<Id, PersonRole[]>(ids.map(id => [id, []]));
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.personId, ids), eq(peopleRelationship.recordState, 'confirmed')));
  for (const id of ids) {
    const own = rows.filter(row => row.personId === id);
    if (own.some(row => row.endDate === null || LocalDate.compare(date, row.endDate) <= 0)) out.get(id)!.push('worker');
    else if (own.length > 0) out.get(id)!.push('former_worker');
  }
  for (const contributor of roleContributorList()) {
    const holders = await contributor.holders(ctx, { personIds: ids, date });
    for (const id of holders) if (out.has(id) && !out.get(id)!.includes(contributor.role)) out.get(id)!.push(contributor.role);
  }
  return out;
});

/** The roles of one Person on a date. */
export const roles = defineQuery('people.roles', async (ctx, input: { personId: Id; date: LocalDate }): Promise<readonly PersonRole[]> =>
  (await rolesMany(ctx, { personIds: [input.personId], date: input.date })).get(input.personId) ?? []);

// ---------------------------------------------------------------------------------------------
// the people port

const factsOf = (row: Row): EmploymentFacts => ({ relationshipId: row.id, personId: row.personId, legalEntityId: row.legalEntityId, start: row.startDate, end: row.endDate });

/**
 * The people-port operations this group answers, for the area's people-port adapter: the
 * facts of a relationship (a confirmed one; a draft or a cancelled one is not employment), the
 * relationships of a Person in force on a date, and all of a Person's confirmed relationships.
 */
export const relationshipsPeoplePort = {
  async employment(ctx: OperationContext, input: { relationshipId: Id }): Promise<EmploymentFacts | null> {
    const row = (await rowsOf(ctx, [input.relationshipId])).get(input.relationshipId);
    return row && row.recordState === 'confirmed' ? factsOf(row) : null;
  },
  async relationshipsOf(ctx: OperationContext, input: { personId: Id; on: LocalDate }): Promise<readonly EmploymentFacts[]> {
    const rows = await ctx.tx.select().from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, input.personId), activeOn(ctx, { date: input.on, column: peopleRelationship.id })))
      .orderBy(asc(peopleRelationship.startDate));
    return rows.map(factsOf);
  },
  async relationshipHistory(ctx: OperationContext, input: { personId: Id }): Promise<readonly EmploymentFacts[]> {
    const rows = await ctx.tx.select().from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, input.personId), eq(peopleRelationship.recordState, 'confirmed')))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id));
    return rows.map(factsOf);
  },
};
