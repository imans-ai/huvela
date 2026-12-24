/**
 * Reading about relationships through the access kernel when the rows read do not carry the subject
 * columns themselves (an Arrangement's history, Expected Days computed on demand): the subjects are
 * given as values (relationship, Person, Legal Entity), the access kernel filters them to the
 * viewer's population and removes what its rule does not allow, and only then is the content loaded
 * for the relationships that remain. The access log is written by the kernel as for any read.
 */
import { type SQL, sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import type { PermissionCode } from '@imans/app-kit';
import type { DataClass } from '../../../db/schema/columns';
import { readWithAccess } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { relationshipKind } from '../../people';

/** A stand-in for the subjects given as values, so the population predicates can name their columns. Never a table of the database. */
const subjectRow = pgTable('worktime_access_subject', {
  id: uuid('id'),
  personId: uuid('person_id'),
  legalEntityId: uuid('legal_entity_id'),
});

export interface SubjectRef {
  readonly id: Id;
  readonly personId: Id;
  readonly legalEntityId: Id;
}

/**
 * The fields `load` returns for the relationships the viewer may read about, each field removed
 * when the rule that reaches the relationship lacks its classes.
 */
export async function readAboutRelationships<F extends Record<string, unknown>>(ctx: OperationContext, input: {
  capability: PermissionCode;
  subjects: readonly SubjectRef[];
  fields: { readonly [K in keyof F]: readonly DataClass[] };
  load(ids: readonly Id[]): Promise<ReadonlyMap<Id, F>>;
}): Promise<Map<Id, Partial<F>>> {
  if (input.subjects.length === 0) return new Map();
  const rows = await readWithAccess<{ id: Id } & F>(ctx, {
    capability: input.capability,
    subjectKind: relationshipKind,
    subject: { person: subjectRow.personId, relationship: subjectRow.id, legalEntity: subjectRow.legalEntityId },
    tables: [],
    fields: input.fields as Readonly<Record<string, readonly DataClass[]>>,
    async query({ where, select }) {
      const values: SQL = sql.join(input.subjects.map(subject => sql`(${subject.id}::uuid, ${subject.personId}::uuid, ${subject.legalEntityId}::uuid)`), sql`, `);
      const result = await ctx.tx.execute(sql`select "id", ${select.accessRules} as "accessRules", "person_id" as "accessPersonId" from (values ${values}) as "worktime_access_subject"("id", "person_id", "legal_entity_id") where ${where}`);
      const allowed = (Array.isArray(result) ? result : (result as unknown as { rows: unknown[] }).rows) as { id: Id; accessRules: string[]; accessPersonId: Id }[];
      const loaded = await input.load(allowed.map(row => row.id));
      return allowed.flatMap((row) => {
        const content = loaded.get(row.id);
        return content ? [{ ...content, ...row } as unknown as { id: Id } & F] : [];
      });
    },
  });
  const out = new Map<Id, Partial<F>>();
  for (const row of rows) {
    const { id, ...rest } = row as unknown as { id: Id } & Record<string, unknown>;
    delete rest.accessHidden;
    out.set(id, rest as Partial<F>);
  }
  return out;
}
