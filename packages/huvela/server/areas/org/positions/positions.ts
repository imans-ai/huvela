/**
 * Positions (ADR 0017): headcount slots with a number unique per Organization, whose title, unit,
 * Job, Establishment, capacity, state and handover overlap date are the Timeline `org.position`.
 * Saving one is refused while position management is off.
 *
 * A save checks the unit, the Job and the Establishment on the version's date (the unit and the Job
 * of the Establishment's Legal Entity or unrestricted), and against the Position's holders, read
 * through the `org.positionHolders` port: a capacity they would exceed, a `planned` or `closed`
 * state while someone still holds the slot, or an Establishment of another Legal Entity than a
 * holder's is refused. Changing the unit or the Job of a filled Position writes the version and then
 * one Movement per holder through the port, in the same transaction, so every holder's Assignment
 * keeps mirroring the Position. A Correction cannot move the holders: it would rewrite their past.
 */
import { and, asc, eq, gt, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { type AuditField, recordAuditEvent } from '../../../kernel/audit';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, newId } from '../../../kernel/ids';
import { defineEventType, publish } from '../../../kernel/outbox';
import { getEstablishment, listEstablishments } from '../../../kernel/structure';
import { LocalDate } from '../../../kernel/time';
import { defineTimeline } from '../../../kernel/timeline';
import { optionalText, recordCode, requiredText, structureToday } from '../structure/kinds';
import { resolveStructure } from '../structure/resolve';
import { orgSettings } from '../structure/settings';
import { type Holding, type Occupancy, capacityExcess, capacityText, holdingsFrom, occupancyOn, usedOn, fteText, fteUnits } from './domain/capacity';
import { orgPositionKind, positionNotFound, refusePosition } from './kinds';
import { positionHolders } from './ports';
import { POSITION_STATES, type PositionState, orgPosition, orgPositionVersion } from './schema';

export type VersionKind = 'change' | 'correction';

/** The change kinds `org.position.changed.v1` carries. */
export const POSITION_CHANGES = ['created', 'changed', 'corrected'] as const;

/** A Position was created, changed or corrected, with the date it takes effect (references only). */
export const orgPositionChanged = defineEventType('org.position.changed.v1', z.object({
  positionId: Id.schema,
  effectiveDate: LocalDate.schema,
  change: z.enum(POSITION_CHANGES),
}));

export const positionTimeline = defineTimeline({
  name: 'org.position',
  table: orgPositionVersion,
  subject: orgPositionKind,
});

/** The values of a Position version. */
export interface PositionValue {
  readonly title: string;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly establishmentId: Id;
  /** Full-time equivalents, a decimal text. */
  readonly capacity: string;
  readonly state: PositionState;
  readonly overlapUntil: LocalDate | null;
}

export interface PositionInput {
  readonly number: string;
  readonly title: string;
  readonly unitId: Id;
  readonly jobId: Id;
  readonly establishmentId: Id;
  readonly capacity: string | number;
  readonly state: PositionState;
  readonly overlapUntil?: LocalDate | null;
  /** The day these values take effect; for a new Position, the day it exists from. */
  readonly validFrom: LocalDate;
  readonly kind?: VersionKind;
  readonly reason?: string | null;
}

/** A Position as read on a date, with its derived occupancy. */
export interface PositionView extends PositionValue {
  readonly id: Id;
  readonly number: string;
  readonly on: LocalDate;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  /** The Legal Entity of the Position's Establishment. */
  readonly legalEntityId: Id | null;
  readonly unitName: string | null;
  readonly jobCode: string | null;
  readonly jobTitle: string | null;
  readonly establishmentName: string | null;
  /** How many relationships hold it on `on`, and the full-time equivalents they use. */
  readonly holders: number;
  readonly used: string;
  /** What is left of the capacity on `on` (never negative). */
  readonly free: string;
  readonly occupancy: Occupancy;
  readonly nextChangeOn: LocalDate | null;
  readonly version: number;
}

export interface PositionHistoryRow extends PositionValue {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
  readonly kind: VersionKind;
  readonly reason: string | null;
  readonly recordedAt: string;
  readonly scheduled: boolean;
}

/** A holding as `org` shows it: when and how much, never who. */
export interface HoldingSpan {
  readonly from: LocalDate;
  readonly until: LocalDate | null;
  readonly fte: string;
}

export interface PositionDetail {
  readonly id: Id;
  readonly number: string;
  readonly version: number;
  readonly on: LocalDate;
  /** The values on `on`, or `null` before the Position's first version. */
  readonly current: PositionView | null;
  readonly knownFrom: LocalDate | null;
  /** Oldest first. */
  readonly history: readonly PositionHistoryRow[];
  /** The holdings from `on` on, and the ones that ended before it, newest first. */
  readonly holdings: readonly HoldingSpan[];
  /** The Movements written for the holders by the save that returned this detail. */
  readonly movements: readonly Id[];
}

type PositionRow = typeof orgPosition.$inferSelect;

const valueOf = (value: PositionValue): PositionValue => ({
  title: value.title,
  unitId: value.unitId,
  jobId: value.jobId,
  establishmentId: value.establishmentId,
  capacity: value.capacity,
  state: value.state,
  overlapUntil: value.overlapUntil ?? null,
});

/** A Position of the Organization, or `not_found`. */
export async function findPosition(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<PositionRow> {
  const query = ctx.tx.select().from(orgPosition).where(and(eq(orgPosition.organizationId, ctx.organization.id), eq(orgPosition.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw positionNotFound();
  return row;
}

/** Whether position management is on for the Organization. */
export async function positionManagementOn(ctx: OperationContext): Promise<boolean> {
  return (await orgSettings(ctx, {})).positionManagement;
}

async function requirePositionManagement(ctx: OperationContext): Promise<void> {
  if (!(await positionManagementOn(ctx))) throw refusePosition('domain_rule_violated', 'positions_off', null);
}

/** The holdings of Positions over `[from, until)`, from the people answer; none while nothing is registered. */
export async function holdingsOf(ctx: OperationContext, positionIds: readonly Id[], from: LocalDate, until: LocalDate | null = null): Promise<Map<Id, Holding[]>> {
  const found = new Map<Id, Holding[]>();
  const answer = positionHolders();
  if (!answer || positionIds.length === 0) return found;
  for (const holding of await answer.holdings(ctx, { positionIds, from, until })) {
    found.set(holding.positionId, [...(found.get(holding.positionId) ?? []), { relationshipId: holding.relationshipId, from: holding.from, until: holding.until, fte: holding.fte }]);
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// Checking a version

interface Checked {
  readonly value: PositionValue;
  readonly legalEntityId: Id;
}

async function checkedValue(ctx: OperationContext, input: PositionInput): Promise<Checked> {
  const title = requiredText(input.title, 'title');
  const capacity = capacityText(input.capacity);
  if (capacity === null) throw refusePosition('invalid_input', 'capacity_invalid', ['capacity']);
  if (!(POSITION_STATES as readonly string[]).includes(input.state)) throw refusePosition('invalid_input', 'state_unknown', ['state']);
  const overlapUntil = input.overlapUntil ?? null;
  if (overlapUntil !== null && overlapUntil < input.validFrom) throw refusePosition('invalid_input', 'overlap_before_start', ['overlapUntil']);
  const establishment = await getEstablishment(ctx, { id: input.establishmentId, on: input.validFrom }).catch(() => {
    throw refusePosition('invalid_input', 'establishment_unknown', ['establishmentId']);
  });
  const closing = input.state === 'closed';
  if (!closing && !establishment.active) throw refusePosition('domain_rule_violated', 'establishment_inactive', ['establishmentId'], { on: input.validFrom });
  const resolved = await resolveStructure(ctx, { on: input.validFrom, unitIds: [input.unitId], jobIds: [input.jobId] });
  const unit = resolved.units[input.unitId];
  const job = resolved.jobs[input.jobId];
  if (!unit || unit.standing === 'missing') throw refusePosition('invalid_input', 'unit_unknown', ['unitId']);
  if (!job || job.standing === 'missing') throw refusePosition('invalid_input', 'job_unknown', ['jobId']);
  if (!closing && unit.standing !== 'valid') throw refusePosition('domain_rule_violated', 'unit_not_open', ['unitId'], { on: input.validFrom });
  if (!closing && job.standing !== 'valid') throw refusePosition('domain_rule_violated', 'job_not_offered', ['jobId'], { on: input.validFrom });
  if (unit.legalEntityId !== null && unit.legalEntityId !== establishment.legalEntityId) {
    throw refusePosition('domain_rule_violated', 'unit_of_another_legal_entity', ['unitId']);
  }
  if (job.legalEntityId !== null && job.legalEntityId !== establishment.legalEntityId) {
    throw refusePosition('domain_rule_violated', 'job_of_another_legal_entity', ['jobId']);
  }
  return {
    value: { title, unitId: input.unitId, jobId: input.jobId, establishmentId: input.establishmentId, capacity, state: input.state, overlapUntil },
    legalEntityId: establishment.legalEntityId,
  };
}

async function refuseDuplicateNumber(ctx: OperationContext, number: string, except: Id | null): Promise<void> {
  const [taken] = await ctx.tx.select({ id: orgPosition.id }).from(orgPosition)
    .where(and(eq(orgPosition.organizationId, ctx.organization.id), eq(orgPosition.number, number)));
  if (taken && taken.id !== except) throw refusePosition('domain_rule_violated', 'duplicate_number', ['number'], { number });
}

/** The checks against the holders over the interval the version holds. */
function checkHolders(holdings: readonly Holding[], value: PositionValue, interval: { from: LocalDate; until: LocalDate | null }, legalEntities: ReadonlyMap<Id, Id>, legalEntityId: Id): void {
  const inInterval = holdings.filter(holding => (interval.until === null || holding.from < interval.until) && (holding.until === null || holding.until > interval.from));
  const reaching = holdingsFrom(inInterval, interval.from);
  if ((value.state === 'closed' || value.state === 'planned') && reaching.length > 0) {
    throw refusePosition('domain_rule_violated', 'position_in_use', ['state'], { count: String(new Set(reaching.map(holding => holding.relationshipId)).size), state: value.state });
  }
  const excess = capacityExcess({ holdings: inInterval, capacity: value.capacity, overlapUntil: value.overlapUntil, interval });
  if (excess) throw refusePosition('domain_rule_violated', 'capacity_below_holders', ['capacity'], { on: excess.on, used: excess.used, limit: excess.limit });
  if (reaching.some(holding => legalEntities.get(holding.relationshipId) !== legalEntityId)) {
    throw refusePosition('domain_rule_violated', 'holders_of_another_legal_entity', ['establishmentId']);
  }
}

// ---------------------------------------------------------------------------------------------
// Commands

/** The People Budget version and line a planned Position comes from (opaque references, ADR 0164). */
export interface BudgetRefs {
  readonly versionRef: string;
  readonly lineRef: string;
}

/**
 * Creates a Position from `validFrom` (no holder yet; the people area links holders). Internal to
 * the group: `savePosition`, the backfill and `createPlannedPositions` (with `budget`) call it.
 */
export async function createPosition(ctx: CommandContext, id: Id, input: PositionInput, budget: BudgetRefs | null = null): Promise<Id> {
  const number = recordCode(input.number, 'number');
  if (input.state === 'closed') throw refusePosition('invalid_input', 'closed_at_creation', ['state']);
  await refuseDuplicateNumber(ctx, number, null);
  const { value, legalEntityId } = await checkedValue(ctx, input);
  await ctx.tx.insert(orgPosition).values({
    id,
    organizationId: ctx.organization.id,
    number,
    budgetVersionRef: budget?.versionRef ?? null,
    budgetLineRef: budget?.lineRef ?? null,
  });
  await recordAuditEvent(ctx, { action: 'org.position.created', subject: { kind: orgPositionKind, id, legalEntityId } });
  await positionTimeline.change(ctx, { subjectId: id, from: input.validFrom, value });
  await publish(ctx, orgPositionChanged, { subject: { kind: orgPositionKind, id }, data: { positionId: id, effectiveDate: input.validFrom, change: 'created' } });
  return id;
}

async function changePosition(ctx: CommandContext, row: PositionRow, input: PositionInput): Promise<readonly Id[]> {
  const kind = input.kind ?? 'change';
  const reason = optionalText(input.reason);
  if (kind === 'correction' && !reason) throw refusePosition('invalid_input', 'reason_required', ['reason']);
  const history = await positionTimeline.history(ctx, { subjectId: row.id });
  if (history.knownFrom === null || input.validFrom < history.knownFrom) {
    throw refusePosition('domain_rule_violated', 'before_position_start', ['validFrom'], { from: history.knownFrom ?? '' });
  }
  const current = history.rows.find(entry => entry.from <= input.validFrom && (entry.to === null || input.validFrom < entry.to)) ?? null;
  const number = recordCode(input.number, 'number');
  if (number !== row.number) await refuseDuplicateNumber(ctx, number, row.id);
  const { value, legalEntityId } = await checkedValue(ctx, input);
  const next = history.rows.find(entry => entry.from > input.validFrom) ?? null;
  const until = kind === 'correction' ? current?.to ?? null : next?.from ?? null;
  const interval = { from: input.validFrom, until };
  const holdings = (await holdingsOf(ctx, [row.id], input.validFrom, until)).get(row.id) ?? [];
  const legalEntities = new Map<Id, Id>();
  const answer = positionHolders();
  if (answer && holdings.length > 0) {
    for (const holding of await answer.holdings(ctx, { positionIds: [row.id], from: input.validFrom, until })) legalEntities.set(holding.relationshipId, holding.legalEntityId);
  }
  checkHolders(holdings, value, interval, legalEntities, legalEntityId);
  const moves = current !== null && (current.value.unitId !== value.unitId || current.value.jobId !== value.jobId);
  const holders = [...new Set(holdingsFrom(holdings, input.validFrom).map(holding => holding.relationshipId))];
  if (moves && holders.length > 0 && kind === 'correction') throw refusePosition('domain_rule_violated', 'correction_moves_holders', ['kind']);

  if (number !== row.number) {
    const fields: AuditField[] = [{ column: orgPosition.number, from: row.number, to: number }];
    await recordAuditEvent(ctx, { action: 'org.position.changed', subject: { kind: orgPositionKind, id: row.id, legalEntityId }, changes: [{ table: orgPosition, id: row.id, fields }] });
  }
  await ctx.tx.update(orgPosition).set({ number, version: row.version + 1 }).where(eq(orgPosition.id, row.id));
  if (kind === 'correction') await positionTimeline.correct(ctx, { subjectId: row.id, from: input.validFrom, value, reason: reason! });
  else await positionTimeline.change(ctx, { subjectId: row.id, from: input.validFrom, value, ...(reason ? { reason } : {}) });
  await publish(ctx, orgPositionChanged, {
    subject: { kind: orgPositionKind, id: row.id },
    data: { positionId: row.id, effectiveDate: input.validFrom, change: kind === 'correction' ? 'corrected' : 'changed' },
  });
  if (!moves || holders.length === 0 || !answer) return [];
  const written = await answer.realign(ctx, { positionId: row.id, effectiveDate: input.validFrom, unitId: value.unitId, jobId: value.jobId, relationshipIds: holders });
  return written.map(item => item.movementId);
}

/**
 * Saves a Position version. Without `id` it creates a Position from `validFrom` (`newId` chooses its
 * id, for the demo and import); with `id` and the version last read it records a Change from
 * `validFrom` (a future date is allowed) or a Correction. Refused while position management is off.
 * Changing the unit or the Job of a filled Position also writes a Movement per holder.
 */
export const savePosition = defineCommand('org.savePosition', async (ctx, input: PositionInput & { id?: Id; newId?: Id }): Promise<PositionDetail> => {
  if (!input.id) {
    await requirePositionManagement(ctx);
    const id = await createPosition(ctx, input.newId ?? newId(), input);
    return detailOf(ctx, id, input.validFrom, []);
  }
  const row = await findPosition(ctx, input.id, { lock: true });
  await requirePositionManagement(ctx);
  ctx.expectVersion(row.version);
  const movements = await changePosition(ctx, row, input);
  return detailOf(ctx, row.id, input.validFrom, movements);
});

// ---------------------------------------------------------------------------------------------
// Queries

interface Names {
  readonly units: Readonly<Record<Id, { label: string | null }>>;
  readonly jobs: Readonly<Record<Id, { label: string | null; code: string | null }>>;
  readonly establishments: ReadonlyMap<Id, { name: string; legalEntityId: Id }>;
}

async function namesOf(ctx: OperationContext, values: readonly PositionValue[], on: LocalDate): Promise<Names> {
  const resolved = await resolveStructure(ctx, { on, unitIds: values.map(value => value.unitId), jobIds: values.map(value => value.jobId) });
  const establishments = await listEstablishments(ctx, { on, includeInactive: true });
  return {
    units: resolved.units,
    jobs: resolved.jobs,
    establishments: new Map(establishments.map(place => [place.id, { name: place.attributes?.name ?? place.registrationFormatted, legalEntityId: place.legalEntityId }])),
  };
}

function viewOf(row: PositionRow, reading: { value: PositionValue; from: LocalDate; to: LocalDate | null }, on: LocalDate, names: Names, holdings: readonly Holding[], later: readonly LocalDate[]): PositionView {
  const value = valueOf(reading.value);
  const { holders, used } = usedOn(holdings, on);
  const capacity = fteUnits(value.capacity) ?? 0;
  return {
    ...value,
    id: row.id,
    number: row.number,
    on,
    from: reading.from,
    to: reading.to,
    legalEntityId: names.establishments.get(value.establishmentId)?.legalEntityId ?? null,
    unitName: names.units[value.unitId]?.label ?? null,
    jobCode: names.jobs[value.jobId]?.code ?? null,
    jobTitle: names.jobs[value.jobId]?.label ?? null,
    establishmentName: names.establishments.get(value.establishmentId)?.name ?? null,
    holders,
    used: fteText(used),
    free: fteText(Math.max(capacity - used, 0)),
    occupancy: occupancyOn(holdings, value.capacity, on),
    nextChangeOn: [...later].sort()[0] ?? null,
    version: row.version,
  };
}

async function detailOf(ctx: OperationContext, id: Id, on: LocalDate, movements: readonly Id[]): Promise<PositionDetail> {
  const row = await findPosition(ctx, id);
  const history = await positionTimeline.history(ctx, { subjectId: id });
  const today = structureToday(ctx);
  const reading = history.rows.find(entry => entry.from <= on && (entry.to === null || on < entry.to));
  const later = history.rows.filter(entry => entry.from > on).map(entry => entry.from);
  const all = (await holdingsOf(ctx, [id], history.knownFrom ?? on)).get(id) ?? [];
  const names = reading ? await namesOf(ctx, [reading.value], on) : null;
  return {
    id: row.id,
    number: row.number,
    version: row.version,
    on,
    current: reading && names ? viewOf(row, reading, on, names, all, later) : null,
    knownFrom: history.knownFrom,
    history: history.rows.map(entry => ({
      ...valueOf(entry.value),
      from: entry.from,
      to: entry.to,
      kind: entry.kind,
      reason: entry.reason,
      recordedAt: entry.recordedAt,
      scheduled: entry.from > today,
    })),
    holdings: [...all].sort((a, b) => (a.from < b.from ? 1 : -1)).map(holding => ({ from: holding.from, until: holding.until, fte: holding.fte })),
    movements,
  };
}

/**
 * Every Position on a date (today by default) with its derived occupancy, by number. Closed
 * Positions only with `includeClosed`. A vacant Position is left out for a viewer who is neither HR
 * nor a manager (`canSeeVacancies`).
 */
export async function positionsOn(ctx: OperationContext, input: {
  on: LocalDate;
  unitIds?: readonly Id[] | null;
  legalEntityId?: Id | null;
  includeClosed?: boolean;
}): Promise<PositionView[]> {
  const { on } = input;
  const rows = await ctx.tx.select().from(orgPosition).where(eq(orgPosition.organizationId, ctx.organization.id)).orderBy(asc(orgPosition.number));
  if (rows.length === 0) return [];
  const readings = await positionTimeline.atMany(ctx, { subjectIds: rows.map(row => row.id), date: on });
  const known = rows.flatMap((row) => {
    const reading = readings.get(row.id);
    return reading?.state === 'known' ? [{ row, reading }] : [];
  });
  const later = new Map<Id, LocalDate[]>();
  const versions = await ctx.tx.select({ subjectId: orgPositionVersion.subjectId, from: orgPositionVersion.validFrom }).from(orgPositionVersion)
    .where(and(eq(orgPositionVersion.organizationId, ctx.organization.id), isNull(orgPositionVersion.supersededAt), gt(orgPositionVersion.validFrom, on)));
  for (const version of versions) later.set(version.subjectId, [...(later.get(version.subjectId) ?? []), version.from]);
  const names = await namesOf(ctx, known.map(item => item.reading.value), on);
  const holdings = await holdingsOf(ctx, known.map(item => item.row.id), on, LocalDate.addDays(on, 1));
  return known
    .map(item => viewOf(item.row, item.reading, on, names, holdings.get(item.row.id) ?? [], later.get(item.row.id) ?? []))
    .filter(view => input.includeClosed || view.state !== 'closed')
    .filter(view => !input.unitIds || input.unitIds.includes(view.unitId))
    .filter(view => !input.legalEntityId || view.legalEntityId === input.legalEntityId);
}

/** One Position on a date (today by default), with its history and its holdings (when and how much, never who). */
export const getPosition = defineQuery('org.position', async (ctx, input: { id: Id; on?: LocalDate | null }): Promise<PositionDetail> =>
  detailOf(ctx, input.id, input.on ?? structureToday(ctx), []),
);

/** A Position resolved on a date: its number, title, unit, Job and state, and where it stands. */
export interface ResolvedPosition {
  readonly id: Id;
  readonly number: string | null;
  readonly title: string | null;
  readonly unitId: Id | null;
  readonly jobId: Id | null;
  readonly establishmentId: Id | null;
  readonly state: PositionState | null;
  readonly standing: 'valid' | 'not_yet' | 'missing';
}

/** Labels and values of many Positions on one date, keyed by id; an unknown id is `missing`. */
export const resolvePositions = defineQuery('org.resolvePositions', async (ctx, input: { on: LocalDate; positionIds: readonly Id[] }): Promise<Readonly<Record<Id, ResolvedPosition>>> => {
  const ids = [...new Set(input.positionIds)];
  const found: Record<Id, ResolvedPosition> = {};
  if (ids.length === 0) return found;
  const rows = await ctx.tx.select().from(orgPosition).where(eq(orgPosition.organizationId, ctx.organization.id));
  const readings = await positionTimeline.atMany(ctx, { subjectIds: ids, date: input.on });
  for (const id of ids) {
    const row = rows.find(item => item.id === id);
    const reading = readings.get(id);
    if (!row) {
      found[id] = { id, number: null, title: null, unitId: null, jobId: null, establishmentId: null, state: null, standing: 'missing' };
      continue;
    }
    if (reading?.state !== 'known') {
      found[id] = { id, number: row.number, title: null, unitId: null, jobId: null, establishmentId: null, state: null, standing: 'not_yet' };
      continue;
    }
    const value = valueOf(reading.value);
    found[id] = { id, number: row.number, title: value.title, unitId: value.unitId, jobId: value.jobId, establishmentId: value.establishmentId, state: value.state, standing: 'valid' };
  }
  return found;
});

export { requirePositionManagement };
