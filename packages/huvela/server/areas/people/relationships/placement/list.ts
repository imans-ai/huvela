/**
 * The group's contributions to the specialist people list (the persons group's frame), each the
 * server half of a client control under the same id:
 *
 * - filters `relationships-placement.unit` (a unit and the units below it), `.job` (the Job or the
 *   Function), `.establishment` and `.cost_centre`, all on today's rows, each one id or a comma
 *   list of ids, any of which matches;
 * - columns `relationships-placement.unit`, `.job`, `.establishment` and `.manager` (the named
 *   manager, or "the head of the unit": resolving who that is belongs to `management`).
 *
 * Every condition is an `exists` over the viewer's own population of relationships, so a Person is
 * matched only through a relationship the viewer may see; a column reads through the access module,
 * so a value whose Data Class the viewer lacks is not shown.
 */
import { type SQL, and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { unitDescendants } from '../../../org';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';
import type { PeopleListColumn, PeopleListFilter } from '../../identity/persons/ports';
import { readAboutRelationships, relationshipPopulation } from '../core/access';
import { relationshipToday } from '../core/kinds';
import { peopleRelationship } from '../core/schema';
import type { ReportingMode } from './domain/placement';
import type { AssignmentFact, ReportingLineFact, WorkSettingFact } from './fact-groups';
import { type PlacementRef, placementLabels } from './reads';
import { peopleAssignment, peopleCostAllocation, peopleWorkSetting } from './schema';
import { assignmentTimeline, reportingLineTimeline, workSettingTimeline } from './timelines';

export const UNIT_FILTER = 'relationships-placement.unit';
export const JOB_FILTER = 'relationships-placement.job';
export const ESTABLISHMENT_FILTER = 'relationships-placement.establishment';
export const COST_CENTRE_FILTER = 'relationships-placement.cost_centre';
export const UNIT_COLUMN = 'relationships-placement.unit';
export const JOB_COLUMN = 'relationships-placement.job';
export const ESTABLISHMENT_COLUMN = 'relationships-placement.establishment';
export const MANAGER_COLUMN = 'relationships-placement.manager';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The ids of a filter's value: one, or a comma list of them; anything not an id is dropped. */
const idsOf = (value: string): Id[] => [...new Set(value.split(',').map(item => item.trim()).filter(item => UUID.test(item)))] as Id[];

/** A row of a placement Timeline in force today for the relationship of the outer query. */
const inForceToday = (table: typeof peopleAssignment | typeof peopleCostAllocation | typeof peopleWorkSetting, today: LocalDate): SQL => sql`${table.organizationId} = ${peopleRelationship.organizationId}
  and ${table.subjectId} = ${peopleRelationship.id} and ${table.supersededAt} is null
  and ${table.validFrom} <= ${today} and (${table.validTo} is null or ${table.validTo} > ${today})`;

/** A Person (the outer query's column) with a relationship the viewer may see whose row in force today satisfies `condition`. */
async function withRow(ctx: OperationContext, person: AnyPgColumn, table: typeof peopleAssignment | typeof peopleCostAllocation | typeof peopleWorkSetting, condition: SQL): Promise<SQL> {
  const reached = await relationshipPopulation(ctx, 'huvela.people.view');
  return sql`exists (select 1 from ${peopleRelationship} where ${peopleRelationship.organizationId} = ${ctx.organization.id} and ${peopleRelationship.personId} = ${person}
    and (${reached}) and exists (select 1 from ${table} where ${inForceToday(table, relationshipToday(ctx))} and (${condition})))`;
}

export const unitFilter: PeopleListFilter = {
  id: UNIT_FILTER,
  async condition(ctx, { value, person }) {
    const ids = idsOf(value);
    if (ids.length === 0) return sql`false`;
    const units = await unitDescendants(ctx, { unitIds: ids, on: relationshipToday(ctx) });
    return units.length === 0 ? sql`false` : withRow(ctx, person, peopleAssignment, inArray(peopleAssignment.unitId, units));
  },
};

export const jobFilter: PeopleListFilter = {
  id: JOB_FILTER,
  condition: (ctx, { value, person }) => {
    const ids = idsOf(value);
    return ids.length === 0
      ? sql`false`
      : withRow(ctx, person, peopleAssignment, or(inArray(peopleAssignment.jobId, ids), inArray(peopleAssignment.functionJobId, ids)) ?? sql`false`);
  },
};

export const establishmentFilter: PeopleListFilter = {
  id: ESTABLISHMENT_FILTER,
  condition: (ctx, { value, person }) => {
    const ids = idsOf(value);
    return ids.length === 0 ? sql`false` : withRow(ctx, person, peopleWorkSetting, inArray(peopleWorkSetting.establishmentId, ids));
  },
};

export const costCentreFilter: PeopleListFilter = {
  id: COST_CENTRE_FILTER,
  condition: (ctx, { value, person }) => {
    const ids = idsOf(value);
    return ids.length === 0
      ? sql`false`
      : withRow(ctx, person, peopleCostAllocation, or(...ids.map(id => sql`${peopleCostAllocation.shares} @> ${JSON.stringify([{ costCentreId: id }])}::jsonb`)) ?? sql`false`);
  },
};

/** One relationship of a list row, as the placement columns show it; a field is absent when its Data Class is not read. */
export interface PlacementCell {
  readonly relationshipId: Id;
  readonly unit?: PlacementRef | null;
  readonly job?: PlacementRef | null;
  readonly establishment?: PlacementRef | null;
  readonly manager?: { readonly mode: ReportingMode; readonly manager: PlacementRef | null } | null;
}

interface CellRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** Today's unit, Job, Establishment and manager of the relationships of one list page the viewer may see. */
export async function placementCells(ctx: OperationContext, personIds: readonly Id[]): Promise<Map<Id, PlacementCell[]>> {
  const out = new Map<Id, PlacementCell[]>();
  if (personIds.length === 0) return out;
  const marker = sql<boolean>`true`;
  const rows = await readAboutRelationships<CellRow>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleRelationship,
    fields: { assignment: ['directory'], workSetting: ['employment'], reportingLine: ['directory'] },
    describe: { list: 'placement' },
    query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, assignment: marker, workSetting: marker, reportingLine: marker, ...select })
      .from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.personId, [...personIds]), where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<CellRow[]>,
  }) as CellRow[];
  const today = relationshipToday(ctx);
  const ids = rows.map(row => row.id);
  const assignments = await assignmentTimeline.atMany(ctx, { subjectIds: ids, date: today });
  const settings = await workSettingTimeline.atMany(ctx, { subjectIds: ids, date: today });
  const lines = await reportingLineTimeline.atMany(ctx, { subjectIds: ids, date: today });
  const labels = placementLabels(ctx);
  for (const row of rows) {
    const assignment = assignments.get(row.id);
    const setting = settings.get(row.id);
    const line = lines.get(row.id);
    const assigned = assignment?.state === 'known' ? assignment.value as AssignmentFact : null;
    const placed = setting?.state === 'known' ? setting.value as WorkSettingFact : null;
    const reporting = line?.state === 'known' ? line.value as ReportingLineFact : null;
    const cell: PlacementCell = {
      relationshipId: row.id,
      ...(row.assignment !== undefined ? { unit: assigned ? await labels.unit(today, assigned.unitId) : null, job: assigned ? await labels.job(today, assigned.jobId) : null } : {}),
      ...(row.workSetting !== undefined ? { establishment: placed ? await labels.establishment(placed.establishmentId) : null } : {}),
      ...(row.reportingLine !== undefined
        ? { manager: reporting ? { mode: reporting.mode, manager: reporting.managerRelationshipId ? (await labels.relationships([reporting.managerRelationshipId])).get(reporting.managerRelationshipId)! : null } : null }
        : {}),
    };
    const personId = row.personId as Id;
    out.set(personId, [...(out.get(personId) ?? []), cell]);
  }
  return out;
}

const cellsOf = (ctx: OperationContext, personIds: readonly Id[]): Promise<ReadonlyMap<Id, unknown>> => placementCells(ctx, personIds);

export const unitColumn: PeopleListColumn = { id: UNIT_COLUMN, values: cellsOf };
export const jobColumn: PeopleListColumn = { id: JOB_COLUMN, values: cellsOf };
export const establishmentColumn: PeopleListColumn = { id: ESTABLISHMENT_COLUMN, values: cellsOf };
export const managerColumn: PeopleListColumn = { id: MANAGER_COLUMN, values: cellsOf };
