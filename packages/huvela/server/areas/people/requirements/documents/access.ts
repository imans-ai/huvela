/**
 * How the requirements groups decide what a viewer sees (ADR 0014 item 7). The relationship is the
 * subject: a requirement state or a completeness finding is shown only for a relationship the
 * viewer reaches under the capability, and only for document types whose Data Class the reaching
 * rule allows ("removal of the Data Class of a document type hides it"). A manager reaches their
 * reports under `huvela.team.use` and gets counts, never a Document.
 *
 * `reachedRelationships` asks the access module once: it selects one flag per Data Class in play
 * and reads which flags the projection removed. The read is written to the access log like any
 * other.
 */
import { type SQL, and, eq, inArray, sql } from 'drizzle-orm';
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../../../db/schema/columns';
import { readWithAccess } from '../../../../kernel/access';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { relationshipKind } from '../../relationships/core/kinds';
import { peopleRelationship } from '../../relationships/core/schema';

const subject = { person: peopleRelationship.personId, relationship: peopleRelationship.id, legalEntity: peopleRelationship.legalEntityId };

/** A relationship the viewer reaches, with the Data Classes the reaching rule allows. */
export interface ReachedRelationship {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
  readonly classes: ReadonlySet<DataClass>;
}

const flag = (dataClass: DataClass) => `class_${dataClass}`;

/**
 * The relationships of a Person (or of a list of ids) the viewer reaches under `capability`, each
 * with the classes of `classes` its rule allows. A relationship outside the population is neither
 * returned nor counted.
 */
export async function reachedRelationships(ctx: OperationContext, input: {
  readonly capability: PermissionCode;
  readonly personId?: Id | null;
  readonly relationshipIds?: readonly Id[] | null;
  readonly classes: readonly DataClass[];
  readonly selfOnly?: boolean;
}): Promise<ReachedRelationship[]> {
  const classes = [...new Set(input.classes)];
  const conditions: SQL[] = [eq(peopleRelationship.organizationId, ctx.organization.id)];
  if (input.personId) conditions.push(eq(peopleRelationship.personId, input.personId));
  if (input.relationshipIds) {
    if (input.relationshipIds.length === 0) return [];
    conditions.push(inArray(peopleRelationship.id, [...input.relationshipIds]));
  }
  const flags = Object.fromEntries(classes.map(dataClass => [flag(dataClass), sql<boolean>`true`]));
  type Row = { id: Id; personId: Id; legalEntityId: Id } & Record<string, unknown>;
  const rows = await readWithAccess<Row>(ctx, {
    capability: input.capability,
    subjectKind: relationshipKind,
    subject,
    tables: peopleRelationship,
    fields: Object.fromEntries(classes.map(dataClass => [flag(dataClass), [dataClass]])),
    ...(input.selfOnly ? { selfOnly: true } : {}),
    describe: { query: 'people.requirements.reach' },
    query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId, ...flags, ...select })
      .from(peopleRelationship)
      .where(and(...conditions, where)) as unknown as Promise<Row[]>,
  });
  return rows.map(row => ({
    id: row.id,
    personId: row.personId as Id,
    legalEntityId: row.legalEntityId as Id,
    classes: new Set(classes.filter(dataClass => !row.accessHidden.includes(flag(dataClass)))),
  }));
}
