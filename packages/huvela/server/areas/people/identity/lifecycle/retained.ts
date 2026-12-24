/**
 * Where a Person's record stands (`recordStage`) and the one way to read it once it is restricted
 * (`retainedRecord`).
 *
 * A restricted record is out of search, lists and the Person Record. It is read by id only, never
 * listed or browsed: a holder of `huvela.people.retained_read` whose Grant covers one of the
 * Person's relationships gives a reason, and the read is written to the access log with it. A
 * record still in ordinary use is refused here (`record_in_use`): it is read through the Person
 * Record as usual.
 */
import { and, asc, eq } from 'drizzle-orm';
import { readWithAccess } from '../../../../kernel/access';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import { relationshipKind } from '../../relationships/core/kinds';
import { peopleRelationship } from '../../relationships/core/schema';
import { civilIdentityNow } from '../persons/civil-identity';
import { notFound, outsidePopulation } from '../persons/errors';
import { personToday } from '../persons/kinds';
import { findPerson } from '../persons/person-rows';
import { reachesPerson } from '../persons/reach';
import { peopleCivilIdentity, peoplePerson } from '../persons/schema';
import type { LifecycleStage } from './domain/stages';
import { refuse } from './errors';
import { stagesOf } from './retention';

export interface RecordStageView {
  readonly personId: Id;
  readonly stage: LifecycleStage;
  /** The last day of the last relationship, once every one has ended. */
  readonly lastDay: LocalDate | null;
  /** The first day the rest of the record is (or will be) restricted. */
  readonly restrictedFrom: LocalDate | null;
  readonly windowDays: number;
}

async function stageView(ctx: OperationContext, personId: Id): Promise<RecordStageView> {
  const { person, windowDays } = await stagesOf(ctx, personId);
  return { personId, stage: person.stage, lastDay: person.lastDay, restrictedFrom: person.restrictedFrom, windowDays };
}

/**
 * Where a Person's record stands today: `active`, `ended` (the profile and emergency contacts are
 * out of use; the rest is in ordinary HR use until `restrictedFrom`) or `restricted`. Computed from
 * the relationships, so it holds whether or not the due work has run. For a viewer who reaches the
 * Person.
 */
export const recordStage = defineQuery('people.recordStage', async (ctx, input: { personId: Id }): Promise<RecordStageView> => {
  await findPerson(ctx, input.personId);
  if (!(await reachesPerson(ctx, 'huvela.people.view', input.personId))) throw outsidePopulation();
  return stageView(ctx, input.personId);
});

export interface RetainedRelationship {
  readonly id: Id;
  readonly legalEntityId: Id;
  readonly kind?: string;
  readonly recordState?: string;
  readonly registrationNumber?: string | null;
  readonly start?: LocalDate;
  readonly end?: LocalDate | null;
}

export interface RetainedRecordView {
  readonly person: { readonly id: Id; readonly displayName: string | null; readonly personCode: string | null };
  readonly stage: RecordStageView;
  /** The Person's relationships the reader's Grant reaches, with the fields of the classes it carries. */
  readonly relationships: readonly RetainedRelationship[];
}

interface Row {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/**
 * Reads a restricted record with a reason, under `huvela.people.retained_read`: the Person's name and
 * code and the relationships the reader's Grant reaches, logged with the reason. Without a reason
 * it is `invalid_input` (`reason_required`); outside every Grant, the no-access state; a record in
 * ordinary use is refused (`record_in_use`).
 */
export const retainedRecord = defineQuery('people.retainedRecord', async (ctx, input: { personId: Id; reason?: string | null }): Promise<RetainedRecordView> => {
  const person = await findPerson(ctx, input.personId);
  if (person.mergedIntoId) throw notFound('person');
  const stage = await stageView(ctx, input.personId);
  if (stage.stage !== 'restricted') throw refuse('domain_rule_violated', 'record_in_use');
  const on = personToday(ctx);
  const rows = await readWithAccess<Row>(ctx, {
    capability: 'huvela.people.retained_read',
    subjectKind: relationshipKind,
    subject: { person: peopleRelationship.personId, relationship: peopleRelationship.id, legalEntity: peopleRelationship.legalEntityId },
    tables: [peopleRelationship, peopleCivilIdentity],
    requireReason: true,
    reason: input.reason ?? null,
    describe: { retained: true, personId: input.personId },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleRelationship.id,
      legalEntityId: peopleRelationship.legalEntityId,
      kind: peopleRelationship.kind,
      recordState: peopleRelationship.recordState,
      registrationNumber: peopleRelationship.registrationNumber,
      start: peopleRelationship.startDate,
      end: peopleRelationship.endDate,
      shortName: peopleCivilIdentity.shortName,
      ...select,
    }).from(peopleRelationship)
      .innerJoin(peoplePerson, and(eq(peoplePerson.organizationId, peopleRelationship.organizationId), eq(peoplePerson.id, peopleRelationship.personId)))
      .leftJoin(peopleCivilIdentity, civilIdentityNow(on))
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, input.personId), where))
      .orderBy(asc(peopleRelationship.startDate)) as unknown as Promise<Row[]>,
  });
  if (rows.length === 0) throw outsidePopulation();
  const named = rows.find(row => typeof row.shortName === 'string');
  return {
    person: { id: person.id, displayName: (named?.shortName ?? null) as string | null, personCode: person.personCode ?? null },
    stage,
    relationships: rows.map(row => ({
      id: row.id,
      legalEntityId: row.legalEntityId as Id,
      ...('kind' in row ? { kind: row.kind as string } : {}),
      ...('recordState' in row ? { recordState: row.recordState as string } : {}),
      ...('registrationNumber' in row ? { registrationNumber: (row.registrationNumber ?? null) as string | null } : {}),
      ...('start' in row ? { start: row.start as LocalDate } : {}),
      ...('end' in row ? { end: (row.end ?? null) as LocalDate | null } : {}),
    })),
  };
});
