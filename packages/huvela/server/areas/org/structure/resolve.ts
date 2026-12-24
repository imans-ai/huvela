/**
 * What other modules ask about the structure without reading its tables:
 *
 * - `resolveStructure`: labels and validity of many units, Jobs and Cost Centres on one date, in one
 *   call (lists, cards, the history of a relationship);
 * - `checkPlacement`: whether a unit, a Job, a Function and a Cost Allocation may be used together
 *   for a relationship of a Legal Entity on a date, with the typed refusal a form shows, and the
 *   allocation written canonically. `people` calls it before it records an assignment or an
 *   allocation.
 */
import { and, eq, inArray } from 'drizzle-orm';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { centreActiveOn } from './cost-centres';
import { type AllocationRow, checkAllocation } from './domain/allocation';
import { jobTimeline } from './jobs';
import { refuse } from './kinds';
import { orgCostCentre, orgJob, orgUnit } from './schema';
import { unitTimeline } from './units';

/** Where a record stands on the date asked. */
export type Standing = 'valid' | 'not_yet' | 'ended' | 'missing';

export interface ResolvedRecord {
  readonly id: Id;
  /** The Job's or the Cost Centre's code; `null` for a unit. */
  readonly code: string | null;
  /** The name or title on the date, else the nearest one recorded; `null` when the record is missing. */
  readonly label: string | null;
  readonly standing: Standing;
  readonly legalEntityId: Id | null;
  /** For a Job: whether a Function may reference it on the date. */
  readonly usableAsFunction?: boolean;
}

export interface ResolvedStructure {
  readonly on: LocalDate;
  readonly units: Readonly<Record<Id, ResolvedRecord>>;
  readonly jobs: Readonly<Record<Id, ResolvedRecord>>;
  readonly costCentres: Readonly<Record<Id, ResolvedRecord>>;
}

const missing = (id: Id): ResolvedRecord => ({ id, code: null, label: null, standing: 'missing', legalEntityId: null });

async function resolveUnits(ctx: OperationContext, ids: readonly Id[], on: LocalDate): Promise<Record<Id, ResolvedRecord>> {
  const found: Record<Id, ResolvedRecord> = {};
  if (ids.length === 0) return found;
  const rows = await ctx.tx.select().from(orgUnit).where(and(eq(orgUnit.organizationId, ctx.organization.id), inArray(orgUnit.id, [...ids])));
  for (const id of ids) {
    const row = rows.find(item => item.id === id);
    if (!row) {
      found[id] = missing(id);
      continue;
    }
    const standing: Standing = on < row.openedOn ? 'not_yet' : row.closedOn !== null && on >= row.closedOn ? 'ended' : 'valid';
    const history = await unitTimeline.history(ctx, { subjectId: id });
    const entry = history.rows.find(item => item.from <= on && (item.to === null || on < item.to))
      ?? (standing === 'not_yet' ? history.rows[0] : history.rows.filter(item => item.from < (row.closedOn ?? on)).at(-1));
    found[id] = { id, code: null, label: entry?.value.name ?? null, standing, legalEntityId: entry?.value.legalEntityId ?? null };
  }
  return found;
}

async function resolveJobs(ctx: OperationContext, ids: readonly Id[], on: LocalDate): Promise<Record<Id, ResolvedRecord>> {
  const found: Record<Id, ResolvedRecord> = {};
  if (ids.length === 0) return found;
  const rows = await ctx.tx.select().from(orgJob).where(and(eq(orgJob.organizationId, ctx.organization.id), inArray(orgJob.id, [...ids])));
  for (const id of ids) {
    const row = rows.find(item => item.id === id);
    if (!row) {
      found[id] = missing(id);
      continue;
    }
    const history = await jobTimeline.history(ctx, { subjectId: id });
    const entry = history.rows.find(item => item.from <= on && (item.to === null || on < item.to)) ?? history.rows.at(on < (history.knownFrom ?? on) ? 0 : -1);
    const ended = row.deactivatedOn !== null && on >= row.deactivatedOn;
    const standing: Standing = history.knownFrom === null || on < history.knownFrom ? 'not_yet' : ended ? 'ended' : 'valid';
    found[id] = {
      id,
      code: row.code,
      label: entry?.value.title ?? null,
      standing,
      legalEntityId: row.legalEntityId,
      usableAsFunction: entry?.value.usableAsFunction ?? false,
    };
  }
  return found;
}

async function resolveCentres(ctx: OperationContext, ids: readonly Id[], on: LocalDate): Promise<Record<Id, ResolvedRecord>> {
  const found: Record<Id, ResolvedRecord> = {};
  if (ids.length === 0) return found;
  const rows = await ctx.tx.select().from(orgCostCentre)
    .where(and(eq(orgCostCentre.organizationId, ctx.organization.id), inArray(orgCostCentre.id, [...ids])));
  for (const id of ids) {
    const row = rows.find(item => item.id === id);
    if (!row) {
      found[id] = missing(id);
      continue;
    }
    const standing: Standing = on < row.activeFrom ? 'not_yet' : centreActiveOn(row, on) ? 'valid' : 'ended';
    found[id] = { id, code: row.code, label: row.name, standing, legalEntityId: row.legalEntityId };
  }
  return found;
}

/** Labels and standing of units, Jobs and Cost Centres on one date, keyed by id; an unknown id is `missing`. */
export const resolveStructure = defineQuery('org.resolve', async (ctx, input: {
  on: LocalDate;
  unitIds?: readonly Id[];
  jobIds?: readonly Id[];
  costCentreIds?: readonly Id[];
}): Promise<ResolvedStructure> => ({
  on: input.on,
  units: await resolveUnits(ctx, [...new Set(input.unitIds ?? [])], input.on),
  jobs: await resolveJobs(ctx, [...new Set(input.jobIds ?? [])], input.on),
  costCentres: await resolveCentres(ctx, [...new Set(input.costCentreIds ?? [])], input.on),
}));

export interface PlacementInput {
  /** The Legal Entity of the relationship. */
  readonly legalEntityId: Id;
  readonly on: LocalDate;
  readonly unitId?: Id | null;
  readonly jobId?: Id | null;
  /** A second Job reference, limited to Jobs usable as a Function. */
  readonly functionJobId?: Id | null;
  readonly costAllocation?: readonly AllocationRow[] | null;
}

/**
 * Checks what an assignment and a Cost Allocation would refer to, for a relationship of
 * `legalEntityId` from `on`; throws the typed refusal naming the field, and returns the allocation
 * with its shares written canonically.
 */
export const checkPlacement = defineQuery('org.checkPlacement', async (ctx, input: PlacementInput): Promise<{ costAllocation: readonly AllocationRow[] | null }> => {
  const resolved = await resolveStructure(ctx, {
    on: input.on,
    unitIds: input.unitId ? [input.unitId] : [],
    jobIds: [input.jobId, input.functionJobId].filter((id): id is Id => Boolean(id)),
    costCentreIds: (input.costAllocation ?? []).map(row => row.costCentreId),
  });
  const otherEntity = (record: ResolvedRecord) => record.legalEntityId !== null && record.legalEntityId !== input.legalEntityId;
  if (input.unitId) {
    const unit = resolved.units[input.unitId]!;
    if (unit.standing === 'missing') throw refuse('invalid_input', 'unit_unknown', ['unitId']);
    if (unit.standing !== 'valid') throw refuse('domain_rule_violated', 'unit_not_open', ['unitId'], { on: input.on });
    if (otherEntity(unit)) throw refuse('domain_rule_violated', 'unit_of_another_legal_entity', ['unitId']);
  }
  for (const [field, id] of [['jobId', input.jobId], ['functionJobId', input.functionJobId]] as const) {
    if (!id) continue;
    const job = resolved.jobs[id]!;
    if (job.standing === 'missing') throw refuse('invalid_input', 'job_unknown', [field]);
    if (job.standing !== 'valid') throw refuse('domain_rule_violated', 'job_not_offered', [field], { on: input.on });
    if (otherEntity(job)) throw refuse('domain_rule_violated', 'job_of_another_legal_entity', [field]);
    if (field === 'functionJobId' && !job.usableAsFunction) throw refuse('domain_rule_violated', 'job_not_usable_as_function', [field]);
  }
  if (!input.costAllocation) return { costAllocation: null };
  const checked = checkAllocation(input.costAllocation);
  if (!checked.valid) {
    throw refuse('invalid_input', `allocation_${checked.issue}`, checked.index === null ? ['costAllocation'] : ['costAllocation', String(checked.index)]);
  }
  for (const [index, row] of checked.rows.entries()) {
    const centre = resolved.costCentres[row.costCentreId]!;
    if (centre.standing === 'missing') throw refuse('invalid_input', 'cost_centre_unknown', ['costAllocation', String(index)]);
    if (centre.standing !== 'valid') throw refuse('domain_rule_violated', 'cost_centre_inactive', ['costAllocation', String(index)]);
    if (otherEntity(centre)) throw refuse('domain_rule_violated', 'cost_centre_of_another_legal_entity', ['costAllocation', String(index)]);
  }
  return { costAllocation: checked.rows };
});
