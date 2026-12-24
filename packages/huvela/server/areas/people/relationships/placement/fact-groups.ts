/**
 * The group's four fact groups (ADR 0015 item 1; ADR 0016 items 2 and 7), registered with the
 * fact-group registry of the relationship core: `work_setting`, `assignment`, `cost_allocation` and
 * `reporting_line`. Each validates a proposed value on the Movement's effective date and over the
 * interval the new row would hold, writes it through its Timeline with the Movement as origin,
 * reads it, and previews the change for the Movement form.
 *
 * What a caller never sees: which module answers for a unit, Job, Cost Centre, Establishment or Work
 * Location (`org`, the structure kernel), the copy of the unit's default Cost Centre when a Movement
 * omits the allocation, the Organization's default reporting mode, and that the graph validity of a
 * Reporting Line is the `management` group's (`reportingGraphIssues`). Before it writes, each group
 * asks the owning module again (`checkPlacement`, `checkWorkSetting`), so a stale proposal cannot
 * record what the structure no longer allows.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { checkAllocation, checkPlacement, getUnit, orgSettings, resolveStructure } from '../../../org';
import { managementChanged } from '../../../../kernel/approvals';
import { HuvelaError } from '../../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { WORK_ARRANGEMENTS, type WorkArrangement } from '../../../../kernel/people-port';
import { checkWorkSetting } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import type { Timeline, TimelineReading } from '../../../../kernel/timeline';
import { reportingGraphIssues } from '../../management/graph';
import { assertPositionHold, positionForAssignment } from '../positions/check';
import { relationshipKind } from '../core/kinds';
import type { FactGroup, FactGroupContext, FactIssue, FactReading } from '../core/ports';
import { statuses, traitsMany } from '../core/reads';
import { peopleRelationship } from '../core/schema';
import {
  type CandidateManager, type ReferenceKind, type ReferenceRecord, type ReportingMode, type Share, REPORTING_MODES, allocationOrDefault, lastDayOf, referenceIssue,
  reportingLineIssues,
} from './domain/placement';
import type { WorkSettingPackData } from './schema';
import { assignmentTimeline, costAllocationTimeline, reportingLineTimeline, workSettingTimeline } from './timelines';

export const WORK_SETTING_GROUP = 'work_setting';
export const ASSIGNMENT_GROUP = 'assignment';
export const COST_ALLOCATION_GROUP = 'cost_allocation';
export const REPORTING_LINE_GROUP = 'reporting_line';

const KEY = 'huvela.people.relationships_placement';

/** The day a reference is checked on when the row has no end it can know of: any end at all is inside it. */
const OPEN_END = LocalDate.parse('9999-12-30');

const issue = (field: readonly string[], rule: string, params?: Readonly<Record<string, string | number>>): FactIssue =>
  ({ field, labelKey: `${KEY}.errors.${rule}`, ...(params ? { params } : {}) });

const idOf = (value: unknown): Id | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() as Id : null);
const objectOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});

async function readMany<V>(ctx: OperationContext, timeline: Timeline<V, unknown>, input: { relationshipIds: readonly Id[]; date: LocalDate; asKnownAt?: Instant }): Promise<ReadonlyMap<Id, FactReading<V>>> {
  if (input.relationshipIds.length === 0) return new Map();
  return timeline.atMany(ctx, { subjectIds: input.relationshipIds, date: input.date, ...(input.asKnownAt ? { asKnownAt: input.asKnownAt } : {}) }) as Promise<ReadonlyMap<Id, TimelineReading<V>>>;
}

/**
 * The last day a new row from the effective date would hold: the day before the group's next row,
 * else the relationship's last day; `null` while neither is known (a hire's rows are open).
 */
async function lastDay(ctx: OperationContext, timeline: Timeline<unknown, unknown>, context: FactGroupContext): Promise<LocalDate | null> {
  const [row] = await ctx.tx.select({ endDate: peopleRelationship.endDate }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, context.relationshipId)))
    .limit(1);
  const history = row ? await timeline.history(ctx, { subjectId: context.relationshipId }) : null;
  const next = history?.rows.find(entry => LocalDate.compare(entry.from, context.effectiveDate) > 0) ?? null;
  return lastDayOf({ from: context.effectiveDate, nextFrom: next?.from ?? null, relationshipEnd: row?.endDate ?? null });
}

/** A typed refusal of another module, as an issue of the proposed value (its copy key and field). */
function refusalIssue(error: unknown, fallbackField: string): FactIssue {
  if (!(error instanceof HuvelaError)) throw error;
  if (error.code === 'not_found') {
    return error.params.subject === 'work_location' ? issue(['workLocationId'], 'work_location_unknown') : issue([fallbackField], 'establishment_unknown');
  }
  const details = error.details as { issues?: readonly { path?: readonly (string | number)[] }[] } | undefined;
  const path = details?.issues?.[0]?.path?.map(String) ?? [fallbackField];
  return { field: path, labelKey: error.i18nKey, ...(Object.keys(error.params).length > 0 ? { params: error.params } : {}) };
}

/** The structure records of a row on its first and last day, for `referenceIssue`. */
async function structureOn(ctx: OperationContext, input: { first: LocalDate; last: LocalDate | null; unitIds?: Id[]; jobIds?: Id[]; costCentreIds?: Id[] }) {
  const ask = { unitIds: input.unitIds ?? [], jobIds: input.jobIds ?? [], costCentreIds: input.costCentreIds ?? [] };
  const first = await resolveStructure(ctx, { on: input.first, ...ask });
  const last = await resolveStructure(ctx, { on: input.last ?? OPEN_END, ...ask });
  return { first, last };
}

function referenceIssueOf(kind: ReferenceKind, field: readonly string[], first: ReferenceRecord | undefined, last: ReferenceRecord | undefined, legalEntityId: Id): FactIssue | null {
  const found = referenceIssue(kind, { first, last, legalEntityId });
  return found ? issue(field, `${kind}_${found}`) : null;
}

const changed = <V extends object>(before: V | null, after: V, fields: readonly (keyof V & string)[]) => fields
  .filter(field => before === null || JSON.stringify(before[field]) !== JSON.stringify(after[field]))
  .map(field => ({ field, before: before?.[field] ?? null, after: after[field] }));

// ---------------------------------------------------------------------------------------------
// work setting

/** A work setting as a form or an import proposes it. */
export interface WorkSettingInput {
  readonly establishmentId?: Id | null;
  readonly workLocationId?: Id | null;
  /** Default: on site. */
  readonly arrangement?: WorkArrangement | null;
}

/** A work setting as stored and read. */
export interface WorkSettingFact {
  readonly establishmentId: Id;
  readonly workLocationId: Id | null;
  readonly arrangement: WorkArrangement;
  readonly packData: WorkSettingPackData;
}

/**
 * Where the relationship works: an Establishment of its Legal Entity, open on the effective date
 * and for as long as the row holds, an optional Work Location in use and not another
 * Establishment's, and the arrangement (`on_site`, `hybrid`, `remote`). The pack's part stays as it
 * was.
 */
export const workSettingGroup: FactGroup<WorkSettingFact> = {
  id: WORK_SETTING_GROUP,
  dataClass: 'employment',
  labelKey: `${KEY}.groups.work_setting`,
  timeline: workSettingTimeline.name,
  async validate(ctx, { before, proposed, context }) {
    const input = objectOf(proposed) as WorkSettingInput;
    const issues: FactIssue[] = [];
    const establishmentId = idOf(input.establishmentId);
    const workLocationId = idOf(input.workLocationId);
    const arrangement = input.arrangement ?? before?.arrangement ?? 'on_site';
    if (!(WORK_ARRANGEMENTS as readonly string[]).includes(arrangement)) issues.push(issue(['arrangement'], 'arrangement_unknown'));
    if (establishmentId === null) issues.push(issue(['establishmentId'], 'establishment_required'));
    else {
      const place = { legalEntityId: context.legalEntityId, establishmentId, workLocationId };
      try {
        await checkWorkSetting(ctx, { ...place, on: context.effectiveDate });
        try {
          await checkWorkSetting(ctx, { ...place, on: (await lastDay(ctx, workSettingTimeline as unknown as Timeline<unknown, unknown>, context)) ?? OPEN_END });
        }
        catch (error) {
          const found = refusalIssue(error, 'establishmentId');
          issues.push(issue(found.field, found.field[0] === 'workLocationId' ? 'work_location_ends_during' : 'establishment_ends_during'));
        }
      }
      catch (error) {
        issues.push(refusalIssue(error, 'establishmentId'));
      }
    }
    const value: WorkSettingFact = {
      establishmentId: establishmentId ?? ('' as Id),
      workLocationId,
      arrangement: arrangement as WorkArrangement,
      packData: before?.packData ?? {},
    };
    return { value, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    await checkWorkSetting(ctx, { legalEntityId, establishmentId: value.establishmentId, workLocationId: value.workLocationId, on: effectiveDate });
    const row = await workSettingTimeline.change(ctx, { subjectId: relationshipId, from: effectiveDate, value: { ...value }, origin });
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    await checkWorkSetting(ctx, { legalEntityId, establishmentId: value.establishmentId, workLocationId: value.workLocationId, on: from });
    const row = await workSettingTimeline.correct(ctx, { subjectId: relationshipId, from, value: { ...value }, reason, origin: { movementId } });
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await workSettingTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
  },
  read: (ctx, input) => readMany(ctx, workSettingTimeline as unknown as Timeline<WorkSettingFact, unknown>, input),
  preview: (before, after) => changed(before, after, ['establishmentId', 'workLocationId', 'arrangement']),
};

async function legalEntityOf(ctx: OperationContext, relationshipId: Id): Promise<Id> {
  const [row] = await ctx.tx.select({ legalEntityId: peopleRelationship.legalEntityId }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, relationshipId)))
    .limit(1);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'employment_relationship' }, message: 'people: no employment_relationship' });
  return row.legalEntityId;
}

// ---------------------------------------------------------------------------------------------
// assignment

/** An assignment as a form or an import proposes it. */
export interface AssignmentInput {
  readonly unitId?: Id | null;
  readonly jobId?: Id | null;
  /** A second Job, usable as a Function. */
  readonly functionJobId?: Id | null;
  /** The Position held: required while position management is on; the unit and Job are then the Position's. */
  readonly positionId?: Id | null;
}

/** An assignment as stored and read: exactly one per relationship on any date. */
export interface AssignmentFact {
  readonly unitId: Id;
  readonly jobId: Id;
  readonly functionJobId: Id | null;
  /** The Position held; `null` while position management is off. */
  readonly positionId: Id | null;
}

/**
 * The unit, the Job and the optional Function: each valid on the effective date and as long as the
 * row holds, of the relationship's Legal Entity or unrestricted; the Function a Job usable as one.
 * With position management on, the Position held (the one in force when the Movement names none),
 * whose unit and Job the Assignment mirrors (the `relationships/positions` group's check).
 */
export const assignmentGroup: FactGroup<AssignmentFact> = {
  id: ASSIGNMENT_GROUP,
  dataClass: 'employment',
  labelKey: `${KEY}.groups.assignment`,
  timeline: assignmentTimeline.name,
  async validate(ctx, { before, proposed, context }) {
    const input = objectOf(proposed) as AssignmentInput;
    const issues: FactIssue[] = [];
    const last = await lastDay(ctx, assignmentTimeline as unknown as Timeline<unknown, unknown>, context);
    const held = await positionForAssignment(ctx, {
      positionId: idOf(input.positionId),
      before: before?.positionId ?? null,
      unitId: idOf(input.unitId),
      jobId: idOf(input.jobId),
      context,
      lastDay: last,
    });
    issues.push(...held.issues);
    const unitId = idOf(input.unitId) ?? held.unitId;
    const jobId = idOf(input.jobId) ?? held.jobId;
    const functionJobId = idOf(input.functionJobId);
    if (unitId === null) issues.push(issue(['unitId'], 'unit_required'));
    if (jobId === null) issues.push(issue(['jobId'], 'job_required'));
    if (functionJobId !== null && functionJobId === jobId) issues.push(issue(['functionJobId'], 'function_same_as_job'));
    const jobIds = [jobId, functionJobId].filter((item): item is Id => item !== null);
    if (unitId !== null || jobIds.length > 0) {
      const on = await structureOn(ctx, { first: context.effectiveDate, last, unitIds: unitId ? [unitId] : [], jobIds });
      const found = [
        unitId ? referenceIssueOf('unit', ['unitId'], on.first.units[unitId], on.last.units[unitId], context.legalEntityId) : null,
        jobId ? referenceIssueOf('job', ['jobId'], on.first.jobs[jobId], on.last.jobs[jobId], context.legalEntityId) : null,
        functionJobId && functionJobId !== jobId ? referenceIssueOf('function', ['functionJobId'], on.first.jobs[functionJobId], on.last.jobs[functionJobId], context.legalEntityId) : null,
      ];
      issues.push(...found.filter((item): item is FactIssue => item !== null));
    }
    const value: AssignmentFact = { unitId: unitId ?? ('' as Id), jobId: jobId ?? ('' as Id), functionJobId, positionId: held.positionId };
    return { value, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    await checkPlacement(ctx, { legalEntityId, on: effectiveDate, unitId: value.unitId, jobId: value.jobId, functionJobId: value.functionJobId });
    await assertPositionHold(ctx, { relationshipId, legalEntityId, effectiveDate, value });
    const row = await assignmentTimeline.change(ctx, { subjectId: relationshipId, from: effectiveDate, value: { ...value }, origin });
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    await checkPlacement(ctx, { legalEntityId, on: from, unitId: value.unitId, jobId: value.jobId, functionJobId: value.functionJobId });
    await assertPositionHold(ctx, { relationshipId, legalEntityId, effectiveDate: from, value });
    const row = await assignmentTimeline.correct(ctx, { subjectId: relationshipId, from, value: { ...value }, reason, origin: { movementId } });
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await assignmentTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
  },
  read: (ctx, input) => readMany(ctx, assignmentTimeline as unknown as Timeline<AssignmentFact, unknown>, input),
  preview: (before, after) => changed(before, after, ['unitId', 'jobId', 'functionJobId', 'positionId']),
};

// ---------------------------------------------------------------------------------------------
// cost allocation

/** A Cost Allocation as a form or an import proposes it: shares, or none to copy the unit's default. */
export interface CostAllocationInput {
  readonly shares?: readonly Share[] | null;
}

/** A Cost Allocation as stored and read: always explicit, never derived. */
export interface CostAllocationFact {
  readonly shares: readonly Share[];
}

/**
 * The default Cost Centre of the unit the Movement assigns, else of the one assigned on the
 * effective date: `null` when that unit has none; `undefined` when the Movement's own unit cannot be
 * read on the date (the assignment group reports that unit, so the allocation adds nothing).
 */
async function unitDefaultOf(ctx: OperationContext, context: FactGroupContext): Promise<Id | null | undefined> {
  const proposed = (context.earlier?.[ASSIGNMENT_GROUP] as AssignmentFact | undefined)?.unitId || null;
  let unitId = proposed;
  if (unitId === null) {
    const reading = await assignmentTimeline.at(ctx, { subjectId: context.relationshipId, date: context.effectiveDate });
    unitId = reading.state === 'known' ? reading.value.unitId : null;
  }
  if (unitId === null) return context.earlier?.[ASSIGNMENT_GROUP] === undefined ? null : undefined;
  const unit = await getUnit(ctx, { id: unitId, on: context.effectiveDate }).catch(() => null);
  if (!unit?.node) return proposed === null ? null : undefined;
  return unit.node.defaultCostCentreId;
}

/**
 * One or more Cost Centres whose shares add up to exactly 1, each active and valid for the
 * relationship's Legal Entity while the row holds. When the Movement sends no shares, the unit's
 * default Cost Centre is copied at 100% and stored: changing the unit's default later never
 * rewrites the relationship.
 */
export const costAllocationGroup: FactGroup<CostAllocationFact> = {
  id: COST_ALLOCATION_GROUP,
  dataClass: 'employment',
  labelKey: `${KEY}.groups.cost_allocation`,
  timeline: costAllocationTimeline.name,
  async validate(ctx, { proposed, context }) {
    const raw = objectOf(proposed).shares;
    const given = Array.isArray(raw) ? raw.map(row => objectOf(row)).map(row => ({ costCentreId: (idOf(row.costCentreId) ?? '') as Id, share: String(row.share ?? '') })) : null;
    const unitDefault = given && given.length > 0 ? null : await unitDefaultOf(ctx, context);
    if (unitDefault === undefined) return { value: { shares: [] }, issues: [] };
    const chosen = allocationOrDefault(given, unitDefault);
    if ('issue' in chosen) return { value: { shares: [] }, issues: [issue(['shares'], 'allocation_no_default')] };
    const checked = checkAllocation(chosen.shares);
    if (!checked.valid) {
      return { value: { shares: chosen.shares }, issues: [issue(checked.index === null ? ['shares'] : ['shares', String(checked.index)], `allocation_${checked.issue}`)] };
    }
    const ids = checked.rows.map(row => row.costCentreId);
    const last = await lastDay(ctx, costAllocationTimeline as unknown as Timeline<unknown, unknown>, context);
    const on = await structureOn(ctx, { first: context.effectiveDate, last, costCentreIds: ids });
    const issues = checked.rows
      .map((row, index) => referenceIssueOf('cost_centre', ['shares', String(index)], on.first.costCentres[row.costCentreId], on.last.costCentres[row.costCentreId], context.legalEntityId))
      .filter((item): item is FactIssue => item !== null);
    return { value: { shares: checked.rows.map(row => ({ costCentreId: row.costCentreId, share: row.share })) }, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    const checked = await checkPlacement(ctx, { legalEntityId, on: effectiveDate, costAllocation: value.shares });
    const shares = (checked.costAllocation ?? value.shares).map(row => ({ costCentreId: row.costCentreId, share: row.share }));
    const row = await costAllocationTimeline.change(ctx, { subjectId: relationshipId, from: effectiveDate, value: { shares }, origin });
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const legalEntityId = await legalEntityOf(ctx, relationshipId);
    const checked = await checkPlacement(ctx, { legalEntityId, on: from, costAllocation: value.shares });
    const shares = (checked.costAllocation ?? value.shares).map(row => ({ costCentreId: row.costCentreId, share: row.share }));
    const row = await costAllocationTimeline.correct(ctx, { subjectId: relationshipId, from, value: { shares }, reason, origin: { movementId } });
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await costAllocationTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
  },
  read: (ctx, input) => readMany(ctx, costAllocationTimeline as unknown as Timeline<CostAllocationFact, unknown>, input),
  preview: (before, after) => changed(before, after, ['shares']),
};

// ---------------------------------------------------------------------------------------------
// reporting line

/** A Reporting Line as a form or an import proposes it. */
export interface ReportingLineInput {
  /** Default: `explicit` when a manager is named, else what was in force, else the Organization's default mode. */
  readonly mode?: ReportingMode | null;
  readonly managerRelationshipId?: Id | null;
  readonly dottedLineIds?: readonly Id[] | null;
}

/** A Reporting Line as stored and read. The manager is a relationship, never a Person. */
export interface ReportingLineFact {
  readonly mode: ReportingMode;
  readonly managerRelationshipId: Id | null;
  readonly dottedLineIds: readonly Id[];
}

/** The relationships a line names, as the rules need them, on a date. */
async function candidatesOf(ctx: OperationContext, ids: readonly Id[], date: LocalDate): Promise<Map<Id, CandidateManager>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();
  const rows = await ctx.tx.select({ id: peopleRelationship.id, personId: peopleRelationship.personId, recordState: peopleRelationship.recordState }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, unique)));
  const confirmed = rows.filter(row => row.recordState === 'confirmed').map(row => row.id);
  const statusOf = await statuses(ctx, { relationshipIds: confirmed, date });
  const traitsOf = await traitsMany(ctx, { relationshipIds: confirmed, date });
  return new Map(rows.map(row => [row.id, {
    id: row.id,
    personId: row.personId,
    mayManage: traitsOf.get(row.id)?.mayManage ?? false,
    inForce: statusOf.get(row.id)?.state === 'active',
  }]));
}

/**
 * The reporting mode (`unit_head`, or `explicit` with a named manager), and the Dotted-line
 * Managers. A named manager is a confirmed relationship in force on the effective date whose traits
 * allow managing, of any Legal Entity, never the Person's own. Whether the line closes a cycle is
 * the `management` group's answer. A Dotted-line Manager is shown and given no right.
 */
export const reportingLineGroup: FactGroup<ReportingLineFact> = {
  id: REPORTING_LINE_GROUP,
  dataClass: 'directory',
  labelKey: `${KEY}.groups.reporting_line`,
  timeline: reportingLineTimeline.name,
  async validate(ctx, { before, proposed, context }) {
    const input = objectOf(proposed) as ReportingLineInput;
    const managerRelationshipId = idOf(input.managerRelationshipId);
    const fallback = before?.mode ?? (await orgSettings(ctx, {})).defaultReportingMode;
    const mode = (input.mode ?? (managerRelationshipId ? 'explicit' : fallback)) as ReportingMode;
    const dottedLineIds = (Array.isArray(input.dottedLineIds) ? input.dottedLineIds : []).map(idOf).filter((id): id is Id => id !== null);
    const candidates = await candidatesOf(ctx, [...(managerRelationshipId ? [managerRelationshipId] : []), ...dottedLineIds], context.effectiveDate);
    const found = reportingLineIssues({ mode, managerRelationshipId, dottedLineIds, self: { id: context.relationshipId, personId: context.personId }, candidates });
    const issues: FactIssue[] = found.map(item => issue([item.field], item.issue));
    const value: ReportingLineFact = { mode, managerRelationshipId: mode === 'explicit' ? managerRelationshipId : null, dottedLineIds: [...new Set(dottedLineIds)] };
    if (issues.length === 0 && (REPORTING_MODES as readonly string[]).includes(mode)) {
      const assigned = context.earlier?.[ASSIGNMENT_GROUP] as AssignmentFact | undefined;
      const graph = await reportingGraphIssues(ctx, {
        relationshipId: context.relationshipId,
        mode,
        managerRelationshipId: value.managerRelationshipId,
        unitId: assigned?.unitId ?? null,
        from: context.effectiveDate,
        lastDay: await lastDay(ctx, reportingLineTimeline as unknown as Timeline<unknown, unknown>, context),
      });
      issues.push(...graph);
    }
    return { value, issues };
  },
  async apply(ctx, { relationshipId, value, effectiveDate, origin }) {
    const before = await reportingLineTimeline.at(ctx, { subjectId: relationshipId, date: effectiveDate });
    const row = await reportingLineTimeline.change(ctx, {
      subjectId: relationshipId,
      from: effectiveDate,
      value: { mode: value.mode, managerRelationshipId: value.managerRelationshipId, dottedLineIds: [...value.dottedLineIds] },
      origin,
    });
    if (before.state === 'known' && (before.value.mode !== value.mode || before.value.managerRelationshipId !== value.managerRelationshipId)) {
      await publishManagementChange(ctx, relationshipId, effectiveDate);
    }
    return { rowId: row.id };
  },
  async correct(ctx, { relationshipId, value, from, reason, movementId }) {
    const row = await reportingLineTimeline.correct(ctx, {
      subjectId: relationshipId,
      from,
      value: { mode: value.mode, managerRelationshipId: value.managerRelationshipId, dottedLineIds: [...value.dottedLineIds] },
      reason,
      origin: { movementId },
    });
    await publishManagementChange(ctx, relationshipId, from);
    return { rowId: row.id };
  },
  async cancel(ctx, { relationshipId, effectiveDate, reason }) {
    await reportingLineTimeline.cancelFuture(ctx, { subjectId: relationshipId, from: effectiveDate, reason });
    await publishManagementChange(ctx, relationshipId, effectiveDate);
  },
  read: (ctx, input) => readMany(ctx, reportingLineTimeline as unknown as Timeline<ReportingLineFact, unknown>, input),
  preview: (before, after) => changed(before, after, ['mode', 'managerRelationshipId', 'dottedLineIds']),
};

/** A changed line alters who manages the relationship: approvals re-resolves its open steps (`people.management.changed.v1`). */
async function publishManagementChange(ctx: CommandContext, relationshipId: Id, effectiveDate: LocalDate): Promise<void> {
  await publish(ctx, managementChanged, { subject: { kind: relationshipKind, id: relationshipId }, data: { effectiveDate, relationshipIds: [relationshipId] } });
}
