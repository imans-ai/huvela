/**
 * Who may read the answers of a collection (ADR 0074). The area that opens a
 * collection declares the Data Class of its answers and of its participation; the engine's reads of
 * individual responses return them only to a reader whom one rule of the access module covers for
 * both classes, under the Host Permission the area reads with, about the subject the area names
 * (the candidate of a scorecard, the reviewee of a review). So a recruiter reads a scorecard with a
 * `recruitment` Grant, and a Grant without that class sees no answer.
 *
 * The area still decides which responses a reader may see (who is on the hiring team, whether an
 * evaluator has submitted their own): the engine checks the class, and writes the Access Log, as
 * a read of the collection about that subject.
 */
import type { PermissionCode } from '@imans/app-kit';
import { sql } from 'drizzle-orm';
import { pgTable, uuid } from 'drizzle-orm/pg-core';
import { type DataClass, readWithAccess } from '../access';
import type { OperationContext } from '../http';
import type { Id, SubjectKind } from '../ids';
import { collectionKind } from './kinds';

/** The reader of a collection's answers, as the reading area names it. */
export interface AnswerReader {
  /** The Host Permission the area reads under (`huvela.recruiting.view`). */
  readonly capability: PermissionCode;
  /**
   * Whom the answers are about: the Person, and the relationship and its Legal Entity when the
   * area knows them, so that unit and Legal Entity Grants reach the read. `unitId` is the
   * subject's own unit (a Candidacy's Opening's), for a Grant over that unit; `record` is the
   * area's record the answers belong to (a Candidacy), so that an Involvement Rule registered for
   * its kind reaches the read through the reader's membership of it.
   */
  readonly subject: {
    readonly personId: Id;
    readonly relationshipId?: Id | null;
    readonly legalEntityId?: Id | null;
    readonly unitId?: Id | null;
    readonly record?: { readonly kind: SubjectKind; readonly id: Id } | null;
  };
  /** Written to the Access Log. */
  readonly reason?: string | null;
}

/** The classes a collection's reads are projected by. */
export interface CollectionClasses {
  readonly id: Id;
  readonly answerClass: DataClass;
  readonly participationClass: DataClass;
}

/** A one-row stand-in for the subject the area names, so the population predicates can be evaluated on it. */
const readerSubject = pgTable('questionnaire_reader_subject', {
  personId: uuid('person_id'),
  relationshipId: uuid('relationship_id'),
  legalEntityId: uuid('legal_entity_id'),
  unitId: uuid('unit_id'),
  recordId: uuid('record_id'),
});

interface ReaderRow {
  readonly id: Id;
  readonly answers: boolean;
  readonly participation: boolean;
}

/** Whether the reader may see the answers of this collection about the subject they name. */
export async function mayReadAnswers(ctx: OperationContext, target: CollectionClasses, reader: AnswerReader): Promise<boolean> {
  const { personId, relationshipId = null, legalEntityId = null, unitId = null, record = null } = reader.subject;
  const values = sql`(values (${personId}::uuid, ${relationshipId}::uuid, ${legalEntityId}::uuid, ${unitId}::uuid, ${record?.id ?? null}::uuid))`;
  const rows = await readWithAccess<ReaderRow>(ctx, {
    capability: reader.capability,
    // Named by its record, the read is logged as a read of that record, which an Involvement Rule of its kind reaches.
    subjectKind: record?.kind ?? collectionKind,
    subject: {
      person: readerSubject.personId,
      relationship: readerSubject.relationshipId,
      legalEntity: readerSubject.legalEntityId,
      ...(unitId === null ? {} : { unit: readerSubject.unitId }),
      ...(record === null ? {} : { record: readerSubject.recordId }),
    },
    tables: [],
    fields: { answers: [target.answerClass], participation: [target.participationClass] },
    reason: reader.reason ?? null,
    query: async ({ where, select }) => {
      const result = await ctx.tx.execute(sql`select ${record?.id ?? target.id}::uuid as "id", true as "answers", true as "participation",
        ${select.accessRules} as "accessRules", ${select.accessPersonId} as "accessPersonId"
        from ${values} as "questionnaire_reader_subject"("person_id", "relationship_id", "legal_entity_id", "unit_id", "record_id")
        where ${where}`);
      return (Array.isArray(result) ? result : (result as { rows: unknown[] }).rows) as ReaderRow[];
    },
  });
  return rows.some(row => row.accessHidden.length === 0);
}
