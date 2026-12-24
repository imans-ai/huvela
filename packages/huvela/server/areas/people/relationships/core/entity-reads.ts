/**
 * The relationships of Legal Entities: the reads other areas use instead of a table of their own
 * fed by people events (time off's roster, the collective absence population, compensation's
 * simulation, worktime's sheet population, the obligations producers) and to find a relationship
 * from its Registration Number (the opening sheets of time off, the import sheet of pay).
 *
 * Unlike the other stable reads of this group, these list relationships nobody named yet, so they
 * apply the reader's population: the caller names the capability it reads for and gets only the
 * relationships the actor reaches under it, or names the Organization for work no person reads
 * row by row (an outbox reaction, a job, an import plan, a generation it authorized with a Host
 * Permission). Only confirmed relationships are employment: a draft or a cancelled one is never
 * returned.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { relationshipPopulation } from './access';
import type { RelationshipKind } from './domain/traits';
import { activeOn } from './reads';
import { peopleRelationship } from './schema';

/**
 * Whose reach a read applies: `{ capability }` limits it to the actor's population under the
 * calling area's capability (`no_permission` without the Host Permission); `'organization'` reads
 * the whole Organization, for work no person reads row by row. A route that shows the rows to a
 * person always passes a capability.
 */
export type RelationshipReader
  = | { readonly capability: PermissionCode }
    | 'organization';

/** One relationship of a Legal Entity, as `relationshipsIn` lists it. */
export interface LegalEntityRelationship {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly kind: RelationshipKind;
  readonly registrationNumber: string | null;
  /** The first day. */
  readonly start: LocalDate;
  /** The last day (inclusive); `null` while open-ended. */
  readonly end: LocalDate | null;
}

export interface RelationshipsInInput {
  readonly legalEntityIds: readonly Id[];
  /** The date the relationships are in force on: started on or before it and not ended before it. */
  readonly on: LocalDate;
  /** Narrows the list: only these Persons, only these kinds. */
  readonly filters?: {
    readonly personIds?: readonly Id[];
    readonly kinds?: readonly RelationshipKind[];
  };
  readonly reader: RelationshipReader;
}

/** The reader's reach over `people_relationship`. */
async function reachOf(ctx: OperationContext, reader: RelationshipReader): Promise<SQL> {
  return reader === 'organization' ? sql`true` : relationshipPopulation(ctx, reader.capability);
}

/**
 * The relationships of some Legal Entities in force on a date, ordered by Legal Entity, start and
 * id. A relationship starting that day is in; one that ended the day before is out; a person on
 * leave is in. Empty lists of Legal Entities, Persons or kinds give an empty answer.
 */
export const relationshipsIn = defineQuery('people.relationshipsIn', async (ctx, input: RelationshipsInInput): Promise<readonly LegalEntityRelationship[]> => {
  const on = LocalDate.parse(input.on);
  const legalEntityIds = [...new Set(input.legalEntityIds)];
  const personIds = input.filters?.personIds;
  const kinds = input.filters?.kinds;
  const reach = await reachOf(ctx, input.reader);
  if (legalEntityIds.length === 0 || personIds?.length === 0 || kinds?.length === 0) return [];
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      inArray(peopleRelationship.legalEntityId, legalEntityIds),
      activeOn(ctx, { date: on, column: peopleRelationship.id }),
      personIds ? inArray(peopleRelationship.personId, [...new Set(personIds)]) : undefined,
      kinds ? inArray(peopleRelationship.kind, [...new Set(kinds)]) : undefined,
      reach,
    ))
    .orderBy(asc(peopleRelationship.legalEntityId), asc(peopleRelationship.startDate), asc(peopleRelationship.id));
  return rows.map(row => ({
    id: row.id,
    personId: row.personId,
    legalEntityId: row.legalEntityId,
    kind: row.kind,
    registrationNumber: row.registrationNumber,
    start: row.startDate,
    end: row.endDate,
  }));
});

export interface RelationshipByNumberInput {
  readonly legalEntityId: Id;
  /** Compared as written, without surrounding spaces. */
  readonly registrationNumber: string;
  readonly reader: RelationshipReader;
}

/** The relationship a Registration Number names, whatever its dates. */
export interface NumberedRelationship {
  readonly id: Id;
  readonly personId: Id;
  readonly start: LocalDate;
  /** The last day (inclusive); `null` while open-ended. */
  readonly end: LocalDate | null;
}

/**
 * The confirmed relationship of a Legal Entity with a Registration Number, current or ended (the
 * number is unique in the Legal Entity forever); `null` when there is none, when it is a draft or
 * cancelled, or when it is outside the reader's population.
 */
export const relationshipByNumber = defineQuery('people.relationshipByNumber', async (ctx, input: RelationshipByNumberInput): Promise<NumberedRelationship | null> => {
  const number = input.registrationNumber.trim();
  const reach = await reachOf(ctx, input.reader);
  if (number === '') return null;
  const [row] = await ctx.tx.select().from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      eq(peopleRelationship.legalEntityId, input.legalEntityId),
      eq(peopleRelationship.registrationNumber, number),
      eq(peopleRelationship.recordState, 'confirmed'),
      reach,
    ))
    .limit(1);
  return row ? { id: row.id, personId: row.personId, start: row.startDate, end: row.endDate } : null;
});
