/**
 * What the screens and the kernel read about where relationships sit.
 *
 * - `placementOf`: the four groups of a Person's relationships for the Employment tab, through the
 *   access module with the relationship as the subject (ADR 0014 item 7). Each group is gated by
 *   its Data Class: the work setting, the Cost Allocation and the Function by `employment`; the
 *   unit, the Job and the Reporting Line by `directory`. For each group: the row in force on the
 *   date, what changes later, and what held before, every reference with its label; for a draft,
 *   what its hire proposes.
 * - `managerCandidates`: relationships that may be named as a manager on a date, for the picker,
 *   inside the viewer's population.
 * - `placementPeoplePort`: the people-port operations this group answers (the work setting that
 *   `structure.employmentContext` reads, unit membership and the "in units" predicate), for the
 *   area's people-port adapter.
 */
import { type SQL, and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { type ResolvedStructure, resolveStructure, unitDescendantsWhere } from '../../../org';
import { type OperationContext, defineQuery } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { UNKNOWN, type Unknown, type WorkArrangement, type WorkSettingFacts } from '../../../../kernel/people-port';
import { getLegalEntity, listEstablishments, listWorkLocations } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import type { TimelineEntry } from '../../../../kernel/timeline';
import { everydayNames, personsMatching } from '../../identity/persons/names';
import { readAboutRelationships } from '../core/access';
import { relationshipToday } from '../core/kinds';
import { activeOn, statuses, traitsMany } from '../core/reads';
import { peopleMovement, peopleRelationship } from '../core/schema';
import type { ReportingMode } from './domain/placement';
import {
  ASSIGNMENT_GROUP, type AssignmentFact, COST_ALLOCATION_GROUP, type CostAllocationFact, REPORTING_LINE_GROUP, type ReportingLineFact, WORK_SETTING_GROUP,
  type WorkSettingFact,
} from './fact-groups';
import { peopleAssignment } from './schema';
import { assignmentTimeline, costAllocationTimeline, reportingLineTimeline, workSettingTimeline } from './timelines';

/** A reference as a screen shows it. `label` is `null` when the record is gone. */
export interface PlacementRef {
  readonly id: Id;
  readonly label: string | null;
  readonly code: string | null;
}

export interface WorkSettingValue {
  readonly establishment: PlacementRef;
  readonly workLocation: PlacementRef | null;
  readonly arrangement: WorkArrangement;
}

export interface AssignmentValue {
  readonly unit: PlacementRef;
  readonly job: PlacementRef;
  /** Absent when the viewer does not read `employment`. */
  readonly function?: PlacementRef | null;
}

export interface CostAllocationValue {
  readonly shares: readonly { readonly costCentre: PlacementRef; readonly share: string }[];
}

export interface ReportingLineValue {
  readonly mode: ReportingMode;
  /** The named manager in `explicit` mode: the relationship and the everyday name of its Person. */
  readonly manager: PlacementRef | null;
  readonly dottedLines: readonly PlacementRef[];
}

/** One row of a group, with its interval and how it was recorded. */
export interface PlacementEntry<V> {
  readonly rowId: Id;
  readonly from: LocalDate;
  /** First day it no longer holds. */
  readonly to: LocalDate | null;
  readonly kind: 'change' | 'correction';
  readonly reason: string | null;
  readonly movementId: Id | null;
  readonly recordedAt: Instant;
  readonly value: V;
}

/** A group of one relationship on a date: in force, coming up, and before. */
export interface PlacementGroupView<V> {
  readonly current: PlacementEntry<V> | null;
  /** Rows starting after the date, soonest first. */
  readonly upcoming: readonly PlacementEntry<V>[];
  /** Rows that ended on or before the date, latest first. */
  readonly past: readonly PlacementEntry<V>[];
}

export interface PlacementRelationshipView {
  readonly id: Id;
  /** Each absent when the viewer may not read the group for this relationship. */
  readonly workSetting?: PlacementGroupView<WorkSettingValue>;
  readonly assignment?: PlacementGroupView<AssignmentValue>;
  readonly costAllocation?: PlacementGroupView<CostAllocationValue>;
  readonly reportingLine?: PlacementGroupView<ReportingLineValue>;
  /** For a draft: what its hire proposes for each group the viewer may read (absent), `null` where it proposes nothing. */
  readonly draft: {
    readonly workSetting?: WorkSettingValue | null;
    readonly assignment?: AssignmentValue | null;
    readonly costAllocation?: CostAllocationValue | null;
    readonly reportingLine?: ReportingLineValue | null;
  } | null;
}

export interface PlacementView {
  readonly personId: Id;
  readonly on: LocalDate;
  readonly relationships: readonly PlacementRelationshipView[];
}

/** The pseudo-fields the access projection decides per relationship, one per Data Class boundary. */
const GROUP_FIELDS = {
  workSetting: ['employment'],
  assignment: ['directory'],
  assignmentFunction: ['employment'],
  costAllocation: ['employment'],
  reportingLine: ['directory'],
  recordState: ['employment'],
} as const;

type GroupField = keyof typeof GROUP_FIELDS;

interface VisibleRow {
  readonly id: Id;
  readonly [field: string]: unknown;
}

/** Labels of every reference the views of a page name, read once. */
export class Labels {
  private readonly ctx: OperationContext;
  private readonly structure = new Map<LocalDate, ResolvedStructure>();
  private establishments: Map<Id, PlacementRef> | null = null;
  private workLocations: Map<Id, PlacementRef> | null = null;
  private readonly names = new Map<Id, PlacementRef>();

  constructor(ctx: OperationContext) {
    this.ctx = ctx;
  }

  /** Units, Jobs and Cost Centres by the names they had on `on`. */
  async resolve(on: LocalDate, ids: { unitIds?: Id[]; jobIds?: Id[]; costCentreIds?: Id[] }) {
    const known = this.structure.get(on);
    const missing = (list: Id[] | undefined, found: Readonly<Record<Id, unknown>> | undefined) => (list ?? []).filter(id => !found?.[id]);
    const ask = { unitIds: missing(ids.unitIds, known?.units), jobIds: missing(ids.jobIds, known?.jobs), costCentreIds: missing(ids.costCentreIds, known?.costCentres) };
    if (!known || ask.unitIds.length + ask.jobIds.length + ask.costCentreIds.length > 0) {
      const fresh = await resolveStructure(this.ctx, { on, ...ask });
      this.structure.set(on, {
        on,
        units: { ...known?.units, ...fresh.units },
        jobs: { ...known?.jobs, ...fresh.jobs },
        costCentres: { ...known?.costCentres, ...fresh.costCentres },
      });
    }
    return this.structure.get(on)!;
  }

  async unit(on: LocalDate, id: Id): Promise<PlacementRef> {
    const record = (await this.resolve(on, { unitIds: [id] })).units[id];
    return { id, label: record?.label ?? null, code: null };
  }

  async job(on: LocalDate, id: Id): Promise<PlacementRef> {
    const record = (await this.resolve(on, { jobIds: [id] })).jobs[id];
    return { id, label: record?.label ?? null, code: record?.code ?? null };
  }

  async costCentre(on: LocalDate, id: Id): Promise<PlacementRef> {
    const record = (await this.resolve(on, { costCentreIds: [id] })).costCentres[id];
    return { id, label: record?.label ?? null, code: record?.code ?? null };
  }

  async establishment(id: Id): Promise<PlacementRef> {
    this.establishments ??= new Map((await listEstablishments(this.ctx, { includeInactive: true }))
      .map(item => [item.id, { id: item.id, label: item.attributes?.name ?? item.registrationFormatted, code: item.registrationFormatted }]));
    return this.establishments.get(id) ?? { id, label: null, code: null };
  }

  async workLocation(id: Id): Promise<PlacementRef> {
    this.workLocations ??= new Map((await listWorkLocations(this.ctx, { includeInactive: true })).map(item => [item.id, { id: item.id, label: item.name, code: null }]));
    return this.workLocations.get(id) ?? { id, label: null, code: null };
  }

  /** Relationships by their Person's everyday name. */
  async relationships(ids: readonly Id[]): Promise<Map<Id, PlacementRef>> {
    const wanted = [...new Set(ids)].filter(id => !this.names.has(id));
    if (wanted.length > 0) {
      const rows = await this.ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId }).from(peopleRelationship)
        .where(and(eq(peopleRelationship.organizationId, this.ctx.organization.id), inArray(peopleRelationship.id, wanted)));
      const names = await everydayNames(this.ctx, rows.map(row => row.personId));
      for (const id of wanted) {
        const row = rows.find(item => item.id === id);
        this.names.set(id, { id, label: row ? names.get(row.personId) ?? null : null, code: null });
      }
    }
    return new Map(ids.map(id => [id, this.names.get(id)!]));
  }

  async workSetting(value: WorkSettingFact): Promise<WorkSettingValue> {
    return {
      establishment: await this.establishment(value.establishmentId),
      workLocation: value.workLocationId ? await this.workLocation(value.workLocationId) : null,
      arrangement: value.arrangement,
    };
  }

  async assignment(on: LocalDate, value: AssignmentFact, withFunction: boolean): Promise<AssignmentValue> {
    const base = { unit: await this.unit(on, value.unitId), job: await this.job(on, value.jobId) };
    if (!withFunction) return base;
    return { ...base, function: value.functionJobId ? await this.job(on, value.functionJobId) : null };
  }

  async costAllocation(on: LocalDate, value: CostAllocationFact): Promise<CostAllocationValue> {
    const shares = [];
    for (const row of value.shares) shares.push({ costCentre: await this.costCentre(on, row.costCentreId), share: row.share });
    return { shares };
  }

  async reportingLine(value: ReportingLineFact): Promise<ReportingLineValue> {
    const refs = await this.relationships([...(value.managerRelationshipId ? [value.managerRelationshipId] : []), ...value.dottedLineIds]);
    return {
      mode: value.mode,
      manager: value.managerRelationshipId ? refs.get(value.managerRelationshipId)! : null,
      dottedLines: value.dottedLineIds.map(id => refs.get(id)!),
    };
  }
}

/** A label reader for one request: units, Jobs, Cost Centres, Establishments, Work Locations and named relationships, each read once. */
export const placementLabels = (ctx: OperationContext): Labels => new Labels(ctx);

/** Splits a group's believed rows around a date, each value turned into what the screen shows. */
async function groupView<S, V>(rows: readonly TimelineEntry<S>[], on: LocalDate, show: (entry: TimelineEntry<S>) => Promise<V>): Promise<PlacementGroupView<V>> {
  const entries: PlacementEntry<V>[] = [];
  for (const entry of rows) {
    entries.push({
      rowId: entry.id,
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      movementId: entry.origin?.movementId ?? null,
      recordedAt: entry.recordedAt,
      value: await show(entry),
    });
  }
  const holds = (entry: PlacementEntry<V>) => LocalDate.compare(entry.from, on) <= 0 && (entry.to === null || LocalDate.compare(on, entry.to) < 0);
  return {
    current: entries.find(holds) ?? null,
    upcoming: entries.filter(entry => LocalDate.compare(entry.from, on) > 0),
    past: entries.filter(entry => entry.to !== null && LocalDate.compare(entry.to, on) <= 0).reverse(),
  };
}

/** The relationships of a Person the viewer may see, with the groups each may be read for. */
async function visibleRows(ctx: OperationContext, personId: Id): Promise<VisibleRow[]> {
  const marker = sql<boolean>`true`;
  return readAboutRelationships<VisibleRow>(ctx, {
    capability: 'huvela.people.view',
    tables: peopleRelationship,
    fields: GROUP_FIELDS,
    describe: { personId, view: 'placement' },
    query: ({ where, select }) => ctx.tx.select({
      id: peopleRelationship.id,
      startDate: peopleRelationship.startDate,
      recordState: peopleRelationship.recordState,
      workSetting: marker,
      assignment: marker,
      assignmentFunction: marker,
      costAllocation: marker,
      reportingLine: marker,
      ...select,
    }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.personId, personId), where))
      .orderBy(asc(peopleRelationship.startDate), asc(peopleRelationship.id)) as unknown as Promise<VisibleRow[]>,
  }) as Promise<VisibleRow[]>;
}

/**
 * The work setting, assignment, Cost Allocation and Reporting Line of a Person's relationships the
 * viewer may see, on a date (default today): each group the viewer may read with what holds, what
 * comes and what held, every reference labelled; a draft's proposed values. Relationships outside
 * the population are left out without a trace.
 */
export const placementOf = defineQuery('people.placementOf', async (ctx, input: { personId: Id; on?: LocalDate | null }): Promise<PlacementView> => {
  const on = input.on ? LocalDate.parse(input.on) : relationshipToday(ctx);
  const rows = await visibleRows(ctx, input.personId);
  const labels = new Labels(ctx);
  const may = (row: VisibleRow, field: GroupField) => row[field] !== undefined;
  const relationships: PlacementRelationshipView[] = [];
  for (const row of rows) {
    const subjectId = row.id;
    const shown = {
      workSetting: may(row, 'workSetting'),
      assignment: may(row, 'assignment'),
      withFunction: may(row, 'assignmentFunction'),
      costAllocation: may(row, 'costAllocation'),
      reportingLine: may(row, 'reportingLine'),
    };
    relationships.push({
      id: row.id,
      ...(shown.workSetting
        ? { workSetting: await groupView((await workSettingTimeline.history(ctx, { subjectId })).rows as unknown as TimelineEntry<WorkSettingFact>[], on, entry => labels.workSetting(entry.value)) }
        : {}),
      ...(shown.assignment
        ? { assignment: await groupView((await assignmentTimeline.history(ctx, { subjectId })).rows as unknown as TimelineEntry<AssignmentFact>[], on, entry => labels.assignment(entry.from, entry.value, shown.withFunction)) }
        : {}),
      ...(shown.costAllocation
        ? { costAllocation: await groupView((await costAllocationTimeline.history(ctx, { subjectId })).rows as unknown as TimelineEntry<CostAllocationFact>[], on, entry => labels.costAllocation(entry.from, entry.value)) }
        : {}),
      ...(shown.reportingLine
        ? { reportingLine: await groupView((await reportingLineTimeline.history(ctx, { subjectId })).rows as unknown as TimelineEntry<ReportingLineFact>[], on, entry => labels.reportingLine(entry.value)) }
        : {}),
      draft: may(row, 'recordState') && row.recordState === 'draft' ? await draftValues(ctx, row, labels, shown) : null,
    });
  }
  return { personId: input.personId, on, relationships };
});

/** Which groups the viewer may read for one relationship. */
interface Shown {
  readonly workSetting: boolean;
  readonly assignment: boolean;
  readonly withFunction: boolean;
  readonly costAllocation: boolean;
  readonly reportingLine: boolean;
}

/** What a draft's hire Movement proposes for the groups the viewer may read. */
async function draftValues(ctx: OperationContext, row: VisibleRow, labels: Labels, shown: Shown): Promise<NonNullable<PlacementRelationshipView['draft']>> {
  const [movement] = await ctx.tx.select({ changes: peopleMovement.changes }).from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.relationshipId, row.id), eq(peopleMovement.type, 'hire'), eq(peopleMovement.state, 'draft')))
    .limit(1);
  const changes = (movement?.changes ?? {}) as Readonly<Record<string, unknown>>;
  const start = row.startDate as LocalDate;
  const work = changes[WORK_SETTING_GROUP] as WorkSettingFact | undefined;
  const assignment = changes[ASSIGNMENT_GROUP] as AssignmentFact | undefined;
  const allocation = changes[COST_ALLOCATION_GROUP] as CostAllocationFact | undefined;
  const line = changes[REPORTING_LINE_GROUP] as ReportingLineFact | undefined;
  return {
    ...(shown.workSetting ? { workSetting: work?.establishmentId ? await labels.workSetting(work) : null } : {}),
    ...(shown.assignment ? { assignment: assignment?.unitId && assignment.jobId ? await labels.assignment(start, assignment, shown.withFunction) : null } : {}),
    ...(shown.costAllocation ? { costAllocation: allocation && allocation.shares.length > 0 ? await labels.costAllocation(start, allocation) : null } : {}),
    ...(shown.reportingLine ? { reportingLine: line ? await labels.reportingLine(line) : null } : {}),
  };
}

/** A relationship that may be named as a manager, as the picker shows it. */
export interface ManagerCandidate {
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly displayName: string;
  readonly legalEntity: string;
  readonly job: string | null;
}

/**
 * Relationships whose Person's name matches every typed word, confirmed and active on the date and
 * allowed to manage, of any Legal Entity, inside the viewer's population: the manager picker.
 */
export const managerCandidates = defineQuery('people.managerCandidates', async (ctx, input: { text: string; on?: LocalDate | null; limit?: number }): Promise<{ readonly items: readonly ManagerCandidate[] }> => {
  const on = input.on ? LocalDate.parse(input.on) : relationshipToday(ctx);
  const persons = await personsMatching(ctx, { text: input.text, on, limit: input.limit ?? 20 });
  if (persons.length === 0) return { items: [] };
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, legalEntityId: peopleRelationship.legalEntityId }).from(peopleRelationship)
    .where(and(
      eq(peopleRelationship.organizationId, ctx.organization.id),
      inArray(peopleRelationship.personId, persons.map(person => person.personId)),
      activeOn(ctx, { date: on, column: peopleRelationship.id }),
    ));
  const ids = rows.map(row => row.id);
  const traitsOf = await traitsMany(ctx, { relationshipIds: ids, date: on });
  const statusOf = await statuses(ctx, { relationshipIds: ids, date: on });
  const assignments = ids.length > 0 ? await assignmentTimeline.atMany(ctx, { subjectIds: ids, date: on }) : new Map();
  const labels = new Labels(ctx);
  const entities = new Map<Id, string>();
  const items: ManagerCandidate[] = [];
  for (const person of persons) {
    for (const row of rows.filter(item => item.personId === person.personId)) {
      if (!traitsOf.get(row.id)?.mayManage || statusOf.get(row.id)?.state !== 'active') continue;
      if (!entities.has(row.legalEntityId)) entities.set(row.legalEntityId, (await getLegalEntity(ctx, { id: row.legalEntityId })).displayName);
      const assignment = assignments.get(row.id);
      const job = assignment?.state === 'known' ? (await labels.job(on, (assignment.value as AssignmentFact).jobId)).label : null;
      items.push({ relationshipId: row.id, personId: row.personId, displayName: person.displayName, legalEntity: entities.get(row.legalEntityId)!, job });
    }
  }
  return { items };
});

// ---------------------------------------------------------------------------------------------
// the people port

/** Whether a relationship is confirmed and in force on a date. */
async function inForce(ctx: OperationContext, relationshipId: Id, on: LocalDate): Promise<boolean> {
  const [row] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId), activeOn(ctx, { date: on, column: peopleRelationship.id })))
    .limit(1);
  return row !== undefined;
}

/**
 * The people-port operations this group answers, for the area's people-port adapter:
 *
 * - `workSetting`: where a relationship works on a date (`structure.employmentContext` reads it):
 *   `null` when it is not in force then, `unknown` when it is but no row covers the date (before an
 *   imported relationship's cutover);
 * - `unitsOf`: the unit it is assigned to on the date (none when not in force or unknown);
 * - `inUnitsWhere`: the relationships assigned on a date to any of the units or a unit below them,
 *   as a condition on a column of relationship ids (the access module's "in units" population).
 */
export const placementPeoplePort = {
  async workSetting(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<WorkSettingFacts | Unknown | null> {
    if (!(await inForce(ctx, input.relationshipId, input.on))) return null;
    const reading = await workSettingTimeline.at(ctx, { subjectId: input.relationshipId, date: input.on });
    if (reading.state !== 'known') return UNKNOWN;
    return { establishmentId: reading.value.establishmentId, workLocationId: reading.value.workLocationId, arrangement: reading.value.arrangement };
  },
  async unitsOf(ctx: OperationContext, input: { relationshipId: Id; on: LocalDate }): Promise<readonly Id[]> {
    if (!(await inForce(ctx, input.relationshipId, input.on))) return [];
    const reading = await assignmentTimeline.at(ctx, { subjectId: input.relationshipId, date: input.on });
    return reading.state === 'known' ? [reading.value.unitId] : [];
  },
  async inUnitsWhere(ctx: OperationContext, input: { unitIds: readonly Id[]; on: LocalDate; column: AnyPgColumn }): Promise<SQL> {
    const units = await unitDescendantsWhere(ctx, { unitIds: input.unitIds, on: input.on, column: peopleAssignment.unitId });
    return sql`(exists (select 1 from ${peopleAssignment}
      where ${peopleAssignment.organizationId} = ${ctx.organization.id} and ${peopleAssignment.subjectId} = ${input.column}
        and ${peopleAssignment.supersededAt} is null and ${peopleAssignment.validFrom} <= ${input.on}
        and (${peopleAssignment.validTo} is null or ${peopleAssignment.validTo} > ${input.on}) and (${units}))
      and ${activeOn(ctx, { date: input.on, column: input.column })})`;
  },
};
