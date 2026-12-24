/**
 * Which relationships a viewer may see pay about, through the access kernel (ADR 0008): the
 * compensation reads about people (the review in the Movement form, the worklists) are computed
 * from other modules' facts and this group's ranges, not read from a table of its own, so the
 * relationships they are about are handed to `readWithAccess` as a list of subject rows. A
 * relationship outside the viewer's population is not returned; one inside whose rule lacks the
 * `compensation` class comes back with `pay: false`. The access log records what was returned.
 * Internal to the group.
 */
import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import { readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipKind } from '../../people';

/** A one-row-per-relationship stand-in for the subjects, so the access predicates can be evaluated on them (never a table). */
const reachSubject = pgTable('compensation_reach', {
  relationshipId: uuid('relationship_id'),
  personId: uuid('person_id'),
  legalEntityId: uuid('legal_entity_id'),
});

export interface ReachSubject {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

interface ReachRow {
  readonly id: Id;
  readonly pay: boolean;
}

/** The relationships of `subjects` the viewer reaches under `capability`, each with whether pay (`compensation`) may be shown. */
export async function reachedPay(
  ctx: OperationContext,
  input: { capability: PermissionCode; subjects: readonly ReachSubject[]; describe?: Readonly<Record<string, string>> },
): Promise<ReadonlyMap<Id, { readonly pay: boolean }>> {
  const unique = [...new Map(input.subjects.map(subject => [subject.relationshipId, subject])).values()];
  if (unique.length === 0) return new Map();
  const rows = await readWithAccess<ReachRow>(ctx, {
    capability: input.capability,
    subjectKind: relationshipKind,
    subject: { person: reachSubject.personId, relationship: reachSubject.relationshipId, legalEntity: reachSubject.legalEntityId },
    tables: [],
    fields: { pay: ['compensation'] },
    ...(input.describe ? { describe: input.describe } : {}),
    query: async ({ where, select }) => {
      const values = sql.join(unique.map(subject => sql`(${subject.relationshipId}::uuid, ${subject.personId}::uuid, ${subject.legalEntityId}::uuid)`), sql`, `);
      const result = await ctx.tx.execute(sql`select "relationship_id" as "id", ${select.accessRules} as "access_rules", "person_id" as "access_person_id", true as "pay" from (values ${values}) as "compensation_reach"("relationship_id", "person_id", "legal_entity_id") where ${where}`);
      const raw = (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as { id: Id; access_rules: string[]; access_person_id: Id; pay: boolean }[];
      return raw.map(row => ({ id: row.id, accessRules: row.access_rules, accessPersonId: row.access_person_id, pay: row.pay }) as unknown as ReachRow);
    },
  });
  return new Map(rows.map(row => [row.id, { pay: row.pay === true }]));
}
