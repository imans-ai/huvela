/**
 * The people area's answer to the Relationship Predicates of the people port: the condition in SQL
 * (`relationshipCondition`) and the facts the in-memory evaluator reads (`relationshipFactsOn`),
 * over the same rows, so that `relationshipMatches` over the facts and the condition agree on every
 * date.
 *
 * - In force: a confirmed relationship from its start to its last day (`activeOn`).
 * - Legal Entity, Relationship Kind and tenure come from `people_relationship`; tenure counts from
 *   `recognised_service_from`, else the start, against the kernel's band thresholds for the date.
 * - Establishment, Work Location and arrangement come from the work setting Timeline; unit and Job
 *   from the assignment Timeline; Worker Category from the contract terms Timeline. A Timeline with
 *   no believed row covering the date is unknown, and an unknown fact matches nothing.
 * - A unit with descendants is resolved through `org` as of the date (open units only).
 * - "Manages people": a Unit Head appointment in force on the date, or a row of the reporting
 *   projection naming the relationship as manager or as the substantive holder on that date.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import {
  type RelationshipFacts, type RelationshipFactsInput, type RelationshipPredicate, type RelationshipSubject, UNKNOWN, tenureRange,
} from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { unitDescendants, unitTree } from '../../org';
import { activeOn } from '../relationships/core/reads';
import { peopleContractTerms, peopleRelationship } from '../relationships/core/schema';
import { contractTermsTimeline } from '../relationships/core/timelines';
import { peopleAssignment, peopleWorkSetting } from '../relationships/placement/schema';
import { assignmentTimeline, workSettingTimeline } from '../relationships/placement/timelines';
import { peopleManagementAppointment, peopleReportingEdge } from './schema';

/** The alias of the relationship row every predicate is written over. */
const RELATIONSHIP = 'k9_relationship';

const ref = (alias: string, column: string) => sql.raw(`"${alias}"."${column}"`);

const idList = (ids: readonly Id[]) => sql.join(ids.map(id => sql`${id}::uuid`), sql`, `);
const textList = (values: readonly string[]) => sql.join(values.map(value => sql`${value}`), sql`, `);

/** `column in (values)`, or `false` for no value. */
const amongIds = (column: SQL, ids: readonly Id[]): SQL => (ids.length === 0 ? sql`false` : sql`${column} in (${idList(ids)})`);
const amongTexts = (column: SQL, values: readonly string[]): SQL => (values.length === 0 ? sql`false` : sql`${column} in (${textList(values)})`);

/** A believed row of a relationship's Timeline covering `on` for which `condition` holds. */
function timelineHolds(ctx: OperationContext, table: PgTable, alias: string, on: LocalDate, condition: (column: (name: string) => SQL) => SQL): SQL {
  const column = (name: string) => ref(alias, name);
  return sql`exists (select 1 from ${table} as ${sql.raw(`"${alias}"`)}
    where ${column('organization_id')} = ${ctx.organization.id} and ${column('subject_id')} = ${ref(RELATIONSHIP, 'id')}
      and ${column('superseded_at')} is null and ${column('valid_from')} <= ${on}::date
      and (${column('valid_to')} is null or ${column('valid_to')} > ${on}::date) and ${condition(column)})`;
}

/** Whether the relationship of `relationship` heads a unit or has a report on `on`. */
function managesPeople(ctx: OperationContext, on: LocalDate, relationship: SQL): SQL {
  const head = (name: string) => ref('k9_head', name);
  const edge = (name: string) => ref('k9_edge', name);
  return sql`(exists (select 1 from ${peopleManagementAppointment} as "k9_head"
      where ${head('organization_id')} = ${ctx.organization.id} and ${head('relationship_id')} = ${relationship}
        and ${head('role')} = 'head' and ${head('unit_id')} is not null and ${head('cancelled_at')} is null
        and ${head('from_date')} <= ${on}::date and (${head('until_date')} is null or ${head('until_date')} >= ${on}::date))
    or exists (select 1 from ${peopleReportingEdge} as "k9_edge"
      where ${edge('organization_id')} = ${ctx.organization.id}
        and (${edge('manager_relationship_id')} = ${relationship} or ${edge('substantive_relationship_id')} = ${relationship})
        and ${edge('valid_from')} <= ${on}::date and (${edge('valid_to')} is null or ${edge('valid_to')} > ${on}::date)))`;
}

/** The service start tenure counts from. */
const serviceFrom = sql`coalesce(${ref(RELATIONSHIP, 'recognised_service_from')}, ${ref(RELATIONSHIP, 'start_date')})`;

async function predicateCondition(ctx: OperationContext, predicate: RelationshipPredicate, on: LocalDate): Promise<SQL> {
  switch (predicate.kind) {
    case 'legal_entity':
      return amongIds(ref(RELATIONSHIP, 'legal_entity_id'), predicate.values);
    case 'relationship_kind':
      return amongTexts(ref(RELATIONSHIP, 'kind'), predicate.values);
    case 'tenure': {
      if (predicate.values.length === 0) return sql`false`;
      const bands = predicate.values.map((band) => {
        const { after, until } = tenureRange(band, on);
        const parts = [
          ...(after === null ? [] : [sql`${serviceFrom} > ${after}::date`]),
          ...(until === null ? [] : [sql`${serviceFrom} <= ${until}::date`]),
        ];
        return parts.length === 0 ? sql`true` : sql`(${sql.join(parts, sql` and `)})`;
      });
      return sql`(${sql.join(bands, sql` or `)})`;
    }
    case 'establishment':
      return timelineHolds(ctx, peopleWorkSetting, 'k9_work_setting', on, column => amongIds(column('establishment_id'), predicate.values));
    case 'work_location':
      return timelineHolds(ctx, peopleWorkSetting, 'k9_work_setting', on, column => amongIds(column('work_location_id'), predicate.values));
    case 'work_arrangement':
      return timelineHolds(ctx, peopleWorkSetting, 'k9_work_setting', on, column => amongTexts(column('arrangement'), predicate.values));
    case 'job':
      return timelineHolds(ctx, peopleAssignment, 'k9_assignment', on, column => amongIds(column('job_id'), predicate.values));
    case 'unit': {
      const units = predicate.descendants && predicate.values.length > 0 ? await unitDescendants(ctx, { unitIds: predicate.values, on }) : predicate.values;
      return timelineHolds(ctx, peopleAssignment, 'k9_assignment', on, column => amongIds(column('unit_id'), units));
    }
    case 'worker_category':
      return timelineHolds(ctx, peopleContractTerms, 'k9_contract_terms', on, column => amongTexts(column('worker_category'), predicate.values));
    case 'manages_people':
      return managesPeople(ctx, on, ref(RELATIONSHIP, 'id'));
  }
}

/**
 * `column` holds a relationship in force on `on` (or, with `subject` `person`, a Person with one)
 * for which every predicate holds.
 */
export async function relationshipCondition(
  ctx: OperationContext,
  input: { predicates: readonly RelationshipPredicate[]; on: LocalDate; column: AnyPgColumn; subject?: RelationshipSubject },
): Promise<SQL> {
  const conditions: SQL[] = [];
  for (const predicate of input.predicates) conditions.push(await predicateCondition(ctx, predicate, input.on));
  const relationship = (name: string) => ref(RELATIONSHIP, name);
  const subject = input.subject === 'person' ? relationship('person_id') : relationship('id');
  return sql`exists (select 1 from ${peopleRelationship} as ${sql.raw(`"${RELATIONSHIP}"`)}
    where ${relationship('organization_id')} = ${ctx.organization.id} and ${subject} = ${input.column}
      and ${relationship('record_state')} = 'confirmed' and ${relationship('start_date')} <= ${input.on}::date
      and (${relationship('end_date')} is null or ${relationship('end_date')} >= ${input.on}::date)
      ${conditions.length > 0 ? sql`and ${sql.join(conditions, sql` and `)}` : sql``})`;
}

/** The unit and the units above it on a date, nearest first, through open units only. */
function lineOf(parents: ReadonlyMap<Id, Id | null>, unitId: Id): Id[] {
  const line: Id[] = [];
  for (let current: Id | null | undefined = unitId; current && parents.has(current) && !line.includes(current); current = parents.get(current)) line.push(current);
  return line;
}

/** The condition on `people_relationship` that picks the relationships asked; `null` when none are. */
async function chosenRelationships(ctx: OperationContext, input: RelationshipFactsInput): Promise<SQL | null> {
  if ('predicates' in input) return relationshipCondition(ctx, { predicates: input.predicates, on: input.on, column: peopleRelationship.id });
  if ('relationshipIds' in input) return input.relationshipIds.length === 0 ? null : inArray(peopleRelationship.id, [...input.relationshipIds]);
  return input.personIds.length === 0 ? null : inArray(peopleRelationship.personId, [...input.personIds]);
}

/**
 * The facts `relationshipMatches` reads, for the relationships in force on the date among those
 * asked, or for every one `relationshipCondition` admits for the predicates asked.
 */
export async function relationshipFactsOn(ctx: OperationContext, input: RelationshipFactsInput): Promise<readonly RelationshipFacts[]> {
  const { on } = input;
  const chosen = await chosenRelationships(ctx, input);
  if (chosen === null) return [];
  const rows = await ctx.tx.select({
    id: peopleRelationship.id,
    personId: peopleRelationship.personId,
    legalEntityId: peopleRelationship.legalEntityId,
    kind: peopleRelationship.kind,
    start: peopleRelationship.startDate,
    end: peopleRelationship.endDate,
    recognisedServiceFrom: peopleRelationship.recognisedServiceFrom,
    managesPeople: managesPeople(ctx, on, sql`${peopleRelationship.id}`).mapWith(Boolean),
  }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      chosen,
      activeOn(ctx, { date: on, column: peopleRelationship.id }),
    ))
    .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id));
  if (rows.length === 0) return [];
  const ids = rows.map(row => row.id);
  const workSettings = await workSettingTimeline.atMany(ctx, { subjectIds: ids, date: on });
  const assignments = await assignmentTimeline.atMany(ctx, { subjectIds: ids, date: on });
  const contractTerms = await contractTermsTimeline.atMany(ctx, { subjectIds: ids, date: on });
  const tree = await unitTree(ctx, { on });
  const parents = new Map(tree.units.map(unit => [unit.id, unit.parentId]));
  return rows.map((row): RelationshipFacts => {
    const work = workSettings.get(row.id);
    const assignment = assignments.get(row.id);
    const terms = contractTerms.get(row.id);
    const workKnown = work?.state === 'known' ? work.value : null;
    const assignmentKnown = assignment?.state === 'known' ? assignment.value : null;
    return {
      relationshipId: row.id,
      personId: row.personId,
      on,
      legalEntityId: row.legalEntityId,
      kind: row.kind,
      start: row.start,
      end: row.end,
      serviceFrom: row.recognisedServiceFrom ?? row.start,
      establishmentId: workKnown ? workKnown.establishmentId : UNKNOWN,
      workLocationId: workKnown ? workKnown.workLocationId : UNKNOWN,
      arrangement: workKnown ? workKnown.arrangement : UNKNOWN,
      unitId: assignmentKnown ? assignmentKnown.unitId : UNKNOWN,
      unitLine: assignmentKnown ? lineOf(parents, assignmentKnown.unitId) : UNKNOWN,
      jobId: assignmentKnown ? assignmentKnown.jobId : UNKNOWN,
      workerCategory: terms?.state === 'known' ? terms.value.workerCategory : UNKNOWN,
      managesPeople: row.managesPeople,
    };
  });
}
