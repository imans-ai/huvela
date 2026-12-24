/**
 * Movement Batches (ADR 0015 item 5): many relationships changed by one decision.
 *
 * A batch is drafted from a filter with common values (the people list's filters and worklists, or
 * people picked on it) or from the rows of a changes sheet; both make the same thing: one draft
 * Movement per relationship, each validated by the fact-group registry and reviewed by the pack, all
 * pointing at the batch. Membership is frozen then. Submitting revalidates every row (errors block),
 * then opens one Approval Case over every member with the batch Request Type; when no route covers
 * the whole batch the approvals module names the groups and the batch is split into one batch per
 * group. Approval applies every Movement in the deciding transaction, all or none; a row whose basis
 * went stale returns the whole batch to draft instead. Removing rows from a batch being decided keeps
 * the decisions; adding rows starts a new round.
 *
 * Hidden from callers: membership freezing, how values are built from common values or rows, the
 * split, the all-or-none application and the staleness check.
 */
import { type SQL, and, asc, desc, eq, inArray } from 'drizzle-orm';
import { cancelCase, openCase, requestType } from '../../../../kernel/approvals';
import type { Resolution } from '../../../../kernel/approvals';
import { recordAuditEvent } from '../../../../kernel/audit';
import { catalogItems } from '../../../../kernel/catalog';
import { HuvelaError } from '../../../../kernel/errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery, isDemoLoad } from '../../../../kernel/http';
import { type Id, newId } from '../../../../kernel/ids';
import { publish } from '../../../../kernel/outbox';
import { getLegalEntity } from '../../../../kernel/structure';
import { type Instant, LocalDate } from '../../../../kernel/time';
import { displayNames } from '../../identity/persons/names';
import { peopleListFilter, peopleListWorklist } from '../../identity/persons/ports';
import { authorizeAboutRelationship, readAboutRelationships, relationshipPopulation } from '../../relationships/core/access';
import { movementReason } from '../../relationships/core/catalogs';
import { allowedGroups, type MovementState } from '../../relationships/core/domain/movement-types';
import { type MovementFinding, type MovementRow, type MovementSubject, insertMovement } from '../../relationships/core/movements';
import { movementKind } from '../../relationships/core/kinds';
import { factGroup, registeredFactGroups } from '../../relationships/core/ports';
import { activeOn } from '../../relationships/core/reads';
import type { RelationshipRow } from '../../relationships/core/rows';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { applyApproved, reviewProposal } from '../engine';
import { type AccessDiff, type Placed, accessDiff } from './domain/access-diff';
import {
  type BatchMovementType, type BatchSource, type BatchState, canChangeMembership, freezeMembership, isBatchMovementType, membershipChange, mergeCommon, revisionOf,
  splitMembers, stateAfterApproval, stateAfterResolution,
} from './domain/batches';
import { batchNotFound, refuse } from './errors';
import { batchApplied } from './events';
import { assignedUnits, unitGrants, unitsOn } from './impact';
import { BATCH_REQUEST_TYPE, batchToday, movementBatchKind } from './kinds';
import { type BatchFilter, peopleMovementBatch } from './schema';

/** The capability a batch is written and read under. */
export const BATCH_CAPABILITY = 'huvela.movements.manage';

/** The most relationships one batch holds; a larger change is several batches. */
export const MAX_BATCH_SIZE = 1000;

export type BatchRow = typeof peopleMovementBatch.$inferSelect;

/** One row of a changes sheet, or of a Reorganization's people: a relationship and its proposed values by group. */
export interface BatchRowInput {
  readonly relationshipId: Id;
  readonly changes: Readonly<Record<string, unknown>>;
}

export interface ProposeBatchInput {
  /** A chosen id (the demo); a new one otherwise. */
  readonly id?: Id | null;
  readonly type: BatchMovementType;
  readonly effectiveDate: LocalDate;
  /** A code of the `people.movement_reason` Catalog. */
  readonly reasonCode?: string | null;
  /** How to find the members; with `common`, the values every member gets. */
  readonly filter?: BatchFilter | null;
  readonly common?: Readonly<Record<string, unknown>> | null;
  /** Or the rows of a changes sheet, each with the values that change (laid over what is in force). */
  readonly rows?: readonly BatchRowInput[] | null;
}

/** One group's before and after in a row, as the group previews it. */
export interface BatchGroupChange {
  readonly code: string;
  readonly labelKey: string;
  readonly entries: readonly { readonly field: string; readonly before: unknown; readonly after: unknown }[];
}

export interface BatchRowView {
  readonly movementId: Id;
  readonly relationshipId: Id;
  readonly personId: Id;
  readonly displayName: string;
  readonly legalEntityId: Id;
  readonly legalEntityName: string;
  readonly movementState: MovementState;
  readonly stale: boolean;
  readonly groups: readonly BatchGroupChange[];
  readonly findings: readonly MovementFinding[];
  readonly recordsOnly: boolean;
}

export interface BatchSummary {
  readonly id: Id;
  readonly type: BatchMovementType;
  readonly reasonCode: string | null;
  readonly effectiveDate: LocalDate;
  readonly state: BatchState;
  readonly source: BatchSource;
  readonly size: number;
  readonly legalEntityIds: readonly Id[];
  readonly staleCount: number;
  readonly reorganizationId: Id | null;
  readonly splitFromId: Id | null;
  readonly createdAt: Instant;
  readonly appliedAt: Instant | null;
  readonly version: number;
}

export interface BatchView extends BatchSummary {
  readonly filter: BatchFilter | null;
  readonly common: Readonly<Record<string, unknown>>;
  readonly approvalCaseId: Id | null;
  readonly importRunId: Id | null;
  /** The batches this one was split into. */
  readonly splitInto: readonly Id[];
  readonly rows: readonly BatchRowView[];
  /** Members outside the viewer's population: counted, never shown. */
  readonly hiddenRows: number;
  readonly counts: { readonly errors: number; readonly warnings: number; readonly stale: number };
  /** Before today: applying it raises Period Impacts where a period is locked. */
  readonly retroactive: boolean;
  /** `null` when the viewer may not read Grants. */
  readonly accessDiff: AccessDiff | null;
  readonly unitNames: Readonly<Record<string, string>>;
  /** The stages of the batch route (its default in code; a published variant may replace it). */
  readonly approvers: readonly { readonly key: string; readonly label: string | null }[];
  readonly can: { readonly submit: boolean; readonly withdraw: boolean; readonly editRows: boolean };
}

export interface ProposeResult {
  readonly batch: BatchView;
  /** Relationships the filter matched that the author may not change (oneself, outside a Grant): left out. */
  readonly excluded: readonly Id[];
}

export type SubmitResult
  = | { readonly status: 'submitted'; readonly batch: BatchSummary }
    | { readonly status: 'split'; readonly batches: readonly BatchSummary[] };

// ---------------------------------------------------------------------------------------------
// Rows and members

const actorOf = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`);

const summaryOf = (row: BatchRow): BatchSummary => ({
  id: row.id,
  type: row.type as BatchMovementType,
  reasonCode: row.reasonCode,
  effectiveDate: row.effectiveDate,
  state: row.state,
  source: row.source,
  size: row.members.length,
  legalEntityIds: row.legalEntityIds,
  staleCount: row.staleMembers.length,
  reorganizationId: row.reorganizationId,
  splitFromId: row.splitFromId,
  createdAt: row.createdAt,
  appliedAt: row.appliedAt,
  version: row.version,
});

/** The batch, or `not_found`. With `lock`, the row is locked until the command commits. */
export async function findBatch(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<BatchRow> {
  const query = ctx.tx.select().from(peopleMovementBatch)
    .where(and(eq(peopleMovementBatch.organizationId, ctx.organization.id), eq(peopleMovementBatch.id, id)))
    .limit(1);
  const [row] = options.lock ? await query.for('update') : await query;
  if (!row) throw batchNotFound();
  return row;
}

async function updateBatch(ctx: CommandContext, row: BatchRow, values: Partial<typeof peopleMovementBatch.$inferInsert>): Promise<BatchRow> {
  const [updated] = await ctx.tx.update(peopleMovementBatch).set({ ...values, version: row.version + 1 })
    .where(and(eq(peopleMovementBatch.organizationId, ctx.organization.id), eq(peopleMovementBatch.id, row.id)))
    .returning();
  return updated!;
}

/** The Movements of a batch, in the order of its members. */
export async function movementsOfBatch(ctx: OperationContext, batch: Pick<BatchRow, 'id' | 'members'>): Promise<MovementRow[]> {
  const rows = await ctx.tx.select().from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.batchId, batch.id)));
  const order = new Map(batch.members.map((id, index) => [id, index]));
  return rows.sort((a, b) => (order.get(a.relationshipId) ?? Number.MAX_SAFE_INTEGER) - (order.get(b.relationshipId) ?? Number.MAX_SAFE_INTEGER));
}

/** The Movements of a batch still waiting to be applied (draft, pending or stale). */
const open = (movements: readonly MovementRow[]) => movements.filter(movement => movement.state === 'draft' || movement.state === 'pending' || movement.state === 'stale');

async function setMovements(ctx: CommandContext, movements: readonly MovementRow[], values: Partial<typeof peopleMovement.$inferInsert>): Promise<void> {
  for (const movement of movements) {
    await ctx.tx.update(peopleMovement).set({ ...values, version: movement.version + 1 })
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)));
  }
}

interface Member {
  readonly row: RelationshipRow;
  readonly subject: MovementSubject;
  readonly legalEntityName: string;
}

/** The relationships of `ids` with the subject a Movement's validation needs; an unknown id is `not_found`. */
async function membersOf(ctx: OperationContext, ids: readonly Id[]): Promise<Map<Id, Member>> {
  const out = new Map<Id, Member>();
  if (ids.length === 0) return out;
  const rows = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...ids])));
  const entities = new Map<Id, { country: string; name: string }>();
  for (const row of rows) {
    let entity = entities.get(row.legalEntityId);
    if (!entity) {
      const view = await getLegalEntity(ctx, { id: row.legalEntityId });
      entity = { country: view.country, name: view.displayName };
      entities.set(row.legalEntityId, entity);
    }
    out.set(row.id, {
      row,
      subject: { id: row.id, personId: row.personId, legalEntityId: row.legalEntityId, country: entity.country, kind: row.kind },
      legalEntityName: entity.name,
    });
  }
  const missing = ids.find(id => !out.has(id));
  if (missing) throw refuse('invalid_input', 'unknown_relationship', ['rows'], { relationshipId: missing });
  return out;
}

/** Which of `ids` lie in the viewer's population for batches. */
async function reachable(ctx: OperationContext, ids: readonly Id[]): Promise<Set<Id>> {
  if (ids.length === 0) return new Set();
  const population = await relationshipPopulation(ctx, BATCH_CAPABILITY);
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...ids]), population));
  return new Set(rows.map(row => row.id));
}

/**
 * The confirmed relationships active on the date that a filter matches inside the author's
 * population: the people list's worklists and filters (each answered by the group that registered
 * it, over the relationship's Person), people picked on the list, or relationships named.
 */
async function matchFilter(ctx: OperationContext, filter: BatchFilter, on: LocalDate): Promise<Id[]> {
  const parts: SQL[] = [
    eq(peopleRelationship.organizationId, ctx.organization.id),
    eq(peopleRelationship.recordState, 'confirmed'),
    activeOn(ctx, { date: on, column: peopleRelationship.id }),
    await relationshipPopulation(ctx, BATCH_CAPABILITY),
  ];
  if (filter.relationshipIds && filter.relationshipIds.length > 0) parts.push(inArray(peopleRelationship.id, [...filter.relationshipIds]));
  if (filter.personIds && filter.personIds.length > 0) parts.push(inArray(peopleRelationship.personId, [...filter.personIds]));
  if (filter.worklist) {
    const worklist = peopleListWorklist(filter.worklist);
    if (!worklist) throw refuse('invalid_input', 'unknown_worklist', ['filter', 'worklist']);
    parts.push(await worklist.condition(ctx, { person: peopleRelationship.personId }));
  }
  for (const [id, value] of Object.entries(filter.filters ?? {})) {
    if (value === '') continue;
    const control = peopleListFilter(id);
    if (!control) throw refuse('invalid_input', 'unknown_filter', ['filter', 'filters', id]);
    parts.push(await control.condition(ctx, { value, person: peopleRelationship.personId }));
  }
  const rows = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
    .where(and(...parts))
    .orderBy(asc(peopleRelationship.personId), asc(peopleRelationship.id))
    .limit(MAX_BATCH_SIZE + 1);
  if (rows.length > MAX_BATCH_SIZE) throw refuse('domain_rule_violated', 'batch_too_large', ['filter'], { max: MAX_BATCH_SIZE });
  return rows.map(row => row.id);
}

/** The values in force on a date for every member, for the groups named. */
async function valuesInForce(ctx: OperationContext, codes: readonly string[], ids: readonly Id[], on: LocalDate): Promise<Map<Id, Record<string, unknown>>> {
  const out = new Map<Id, Record<string, unknown>>(ids.map(id => [id, {}]));
  for (const code of codes) {
    const group = factGroup(code);
    if (!group || ids.length === 0) continue;
    const readings = await group.read(ctx, { relationshipIds: ids, date: on });
    for (const id of ids) {
      const reading = readings.get(id);
      if (reading?.state === 'known') out.get(id)![code] = reading.value;
    }
  }
  return out;
}

/** The row in force for each group a Movement changes, on its date, for the staleness check. */
async function rowsInForce(ctx: OperationContext, movements: readonly MovementRow[]): Promise<Map<Id, Record<string, Id | null>>> {
  const out = new Map<Id, Record<string, Id | null>>(movements.map(movement => [movement.id, {}]));
  const byDate = new Map<LocalDate, MovementRow[]>();
  for (const movement of movements) byDate.set(movement.effectiveDate, [...(byDate.get(movement.effectiveDate) ?? []), movement]);
  for (const [date, list] of byDate) {
    const codes = [...new Set(list.flatMap(movement => Object.keys(movement.changes)))];
    for (const code of codes) {
      const group = factGroup(code);
      if (!group) continue;
      const readings = await group.read(ctx, { relationshipIds: list.map(movement => movement.relationshipId), date });
      for (const movement of list) {
        if (!(code in movement.changes)) continue;
        const reading = readings.get(movement.relationshipId);
        out.get(movement.id)![code] = reading?.state === 'known' ? reading.id : null;
      }
    }
  }
  return out;
}

/** Whether a Movement's basis changed: a group's row in force is no longer the one it was based on. */
function isStale(movement: MovementRow, current: Readonly<Record<string, Id | null>>): boolean {
  return Object.keys(movement.changes).some(code => (movement.basedOn[code] ?? null) !== (current[code] ?? null));
}

async function checkReason(ctx: OperationContext, code: string | null | undefined, on: LocalDate): Promise<string | null> {
  const reason = code?.trim() || null;
  if (reason === null) return null;
  const offered = await catalogItems(ctx, { kind: movementReason.key, on });
  if (!offered.items.some(item => item.code === reason)) throw refuse('invalid_input', 'unknown_reason', ['reasonCode']);
  return reason;
}

/** The groups a type may carry, from what is registered, for the common values' check. */
function checkGroups(type: BatchMovementType, values: Readonly<Record<string, unknown>>): void {
  const allowed = allowedGroups(type, registeredFactGroups().map(group => ({ code: group.id })));
  const extra = Object.keys(values).find(code => !allowed.includes(code));
  if (extra) throw refuse('invalid_input', 'group_not_allowed', ['common', extra], { group: extra });
}

// ---------------------------------------------------------------------------------------------
// Drafting

/** What drafting a batch needs, whoever drafts it (a filter, a sheet, a Reorganization, the demo). */
export interface DraftBatchInput {
  readonly id?: Id | null;
  readonly type: BatchMovementType;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly source: BatchSource;
  readonly filter?: BatchFilter | null;
  readonly common?: Readonly<Record<string, unknown>>;
  /** Each member with its own proposed values, or `null` to build them from the common values. */
  readonly rows: readonly { readonly relationshipId: Id; readonly changes: Readonly<Record<string, unknown>> | null }[];
  readonly importRunId?: Id | null;
  readonly reorganizationId?: Id | null;
  readonly splitFromId?: Id | null;
  /** Chosen Movement ids, by relationship (the demo). */
  readonly movementIds?: Readonly<Record<string, Id>>;
  /** Lay each row's values over the member's values in force (rows that name only what changes: a Reorganization's moves). */
  readonly merge?: boolean;
}

/**
 * Adds one draft Movement per row to a batch: the values from the row, or the common values laid
 * over the member's values in force; each validated and reviewed by the pack, pointing at the batch.
 */
async function addMovements(
  ctx: CommandContext,
  batch: Pick<BatchRow, 'id' | 'type' | 'effectiveDate' | 'reasonCode' | 'common'>,
  rows: DraftBatchInput['rows'],
  movementIds: Readonly<Record<string, Id>> = {},
  merge = false,
): Promise<{ movements: MovementRow[]; errors: number }> {
  const ids = rows.map(row => row.relationshipId);
  const members = await membersOf(ctx, ids);
  const common = batch.common;
  const codes = [...new Set([...Object.keys(common), ...(merge ? rows.flatMap(row => Object.keys(row.changes ?? {})) : [])])];
  const before = await valuesInForce(ctx, codes, ids.filter(id => merge || rows.find(row => row.relationshipId === id)?.changes === null), batch.effectiveDate);
  const out: MovementRow[] = [];
  let errors = 0;
  for (const row of rows) {
    const member = members.get(row.relationshipId)!;
    if (member.row.recordState !== 'confirmed') throw refuse('domain_rule_violated', 'relationship_not_confirmed', ['rows'], { relationshipId: row.relationshipId });
    const held = before.get(row.relationshipId) ?? {};
    const proposed = row.changes === null ? mergeCommon(held, common) : merge ? mergeCommon(held, row.changes) : row.changes;
    const { validated, findings } = await reviewProposal(ctx, { subject: member.subject, type: batch.type, effectiveDate: batch.effectiveDate, proposed });
    errors += findings.filter(finding => finding.severity === 'error').length;
    const movement = await insertMovement(ctx, { id: movementIds[row.relationshipId] ?? null, subject: member.subject, type: batch.type, reasonCode: batch.reasonCode, effectiveDate: batch.effectiveDate, validated });
    const [linked] = await ctx.tx.update(peopleMovement).set({ batchId: batch.id, version: movement.version + 1 })
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)))
      .returning();
    out.push(linked!);
  }
  return { movements: out, errors };
}

/**
 * Withdraws Movements of a batch that will never be applied, without touching the batch's case
 * (the Movement core's `closeMovement` would cancel it, and with it every other row).
 */
async function withdrawRows(ctx: CommandContext, movements: readonly MovementRow[], reason: string): Promise<void> {
  if (movements.length === 0) return;
  const members = await membersOf(ctx, movements.map(movement => movement.relationshipId));
  for (const movement of movements) {
    const { subject } = members.get(movement.relationshipId)!;
    await ctx.tx.update(peopleMovement).set({ state: 'withdrawn', version: movement.version + 1 })
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)));
    await recordAuditEvent(ctx, {
      action: 'people.movement.withdrawn',
      subject: { kind: movementKind, id: movement.id, personId: subject.personId, legalEntityId: subject.legalEntityId, employmentRelationshipId: subject.id },
      reason,
      changes: [{ table: peopleMovement, id: movement.id, fields: [{ column: peopleMovement.state, from: movement.state, to: 'withdrawn' }] }],
    });
  }
}

/**
 * Drafts a batch whose members the caller already authorized: the record with its frozen
 * membership, and one draft Movement per member. For the commands below, the changes sheet, a
 * Reorganization and the demo.
 */
export async function insertBatch(ctx: CommandContext, input: DraftBatchInput): Promise<BatchRow> {
  if (!isBatchMovementType(input.type)) throw refuse('invalid_input', 'type_not_batchable', ['type']);
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  const members = [...new Set(input.rows.map(row => row.relationshipId))];
  if (members.length === 0) throw refuse('domain_rule_violated', 'batch_empty', ['rows']);
  if (members.length !== input.rows.length) throw refuse('invalid_input', 'duplicate_row', ['rows']);
  if (members.length > MAX_BATCH_SIZE) throw refuse('domain_rule_violated', 'batch_too_large', ['rows'], { max: MAX_BATCH_SIZE });
  const common = input.common ?? {};
  checkGroups(input.type, common);
  const id = input.id ?? newId();
  const loaded = await membersOf(ctx, members);
  const legalEntityIds = [...new Set([...loaded.values()].map(member => member.row.legalEntityId))];
  const [row] = await ctx.tx.insert(peopleMovementBatch).values({
    id,
    organizationId: ctx.organization.id,
    type: input.type,
    reasonCode: input.reasonCode,
    effectiveDate,
    state: 'draft',
    source: input.source,
    filter: input.filter ?? null,
    common,
    members,
    legalEntityIds,
    importRunId: input.importRunId ?? null,
    reorganizationId: input.reorganizationId ?? null,
    splitFromId: input.splitFromId ?? null,
    requestedBy: actorOf(ctx),
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.drafted',
    subject: { kind: movementBatchKind, id, ...(legalEntityIds.length === 1 ? { legalEntityId: legalEntityIds[0]! } : {}) },
    changes: [{ table: peopleMovementBatch, id, fields: [peopleMovementBatch.type, peopleMovementBatch.effectiveDate, peopleMovementBatch.state, peopleMovementBatch.members] }],
  });
  await addMovements(ctx, row!, input.rows, input.movementIds ?? {}, input.merge ?? false);
  return row!;
}

/**
 * Appends one member to a draft batch with a Movement built from the values given laid over its
 * values in force (a changes sheet names only the fields that change). For the changes sheet, whose
 * rows arrive one command at a time inside the commit's transaction. Returns the Movement.
 */
export async function appendRow(ctx: CommandContext, batch: BatchRow, row: { relationshipId: Id; changes: Readonly<Record<string, unknown>> }): Promise<{ batch: BatchRow; movement: MovementRow }> {
  if (batch.state !== 'draft') throw refuse('domain_rule_violated', 'batch_not_draft', null, { state: batch.state });
  if (batch.members.includes(row.relationshipId)) throw refuse('invalid_input', 'duplicate_row', ['rows'], { relationshipId: row.relationshipId });
  if (batch.members.length >= MAX_BATCH_SIZE) throw refuse('domain_rule_violated', 'batch_too_large', ['rows'], { max: MAX_BATCH_SIZE });
  const before = await valuesInForce(ctx, Object.keys(row.changes), [row.relationshipId], batch.effectiveDate);
  const changes = mergeCommon(before.get(row.relationshipId) ?? {}, row.changes);
  const [movement] = (await addMovements(ctx, batch, [{ relationshipId: row.relationshipId, changes }])).movements;
  const loaded = await membersOf(ctx, [...batch.members, row.relationshipId]);
  const updated = await updateBatch(ctx, batch, {
    members: [...batch.members, row.relationshipId],
    legalEntityIds: [...new Set([...loaded.values()].map(member => member.row.legalEntityId))],
  });
  return { batch: updated, movement: movement! };
}

/** Withdraws one row of a draft batch (undoing a changes sheet's row); a batch left empty is withdrawn. */
export async function dropRow(ctx: CommandContext, batch: BatchRow, movement: MovementRow, reason: string): Promise<BatchRow> {
  if (batch.state !== 'draft') throw refuse('domain_rule_violated', 'batch_not_draft', null, { state: batch.state });
  await withdrawRows(ctx, [movement], reason);
  const members = batch.members.filter(id => id !== movement.relationshipId);
  return updateBatch(ctx, batch, { members, ...(members.length === 0 ? { state: 'withdrawn' as const } : {}) });
}

/** Every batch command and read needs the Host Permission behind its capability. */
function requireManage(ctx: OperationContext): void {
  if (!ctx.can(BATCH_CAPABILITY)) throw new HuvelaError('no_permission', { params: { permission: BATCH_CAPABILITY } });
}

/** Refuses a write about any member the author may not change (oneself, outside a Grant), or collects them when `collect`. */
async function authorizeMembers(ctx: OperationContext, ids: readonly Id[], collect: boolean): Promise<{ allowed: Id[]; excluded: Id[] }> {
  const members = await membersOf(ctx, ids);
  const allowed: Id[] = [];
  const excluded: Id[] = [];
  for (const id of ids) {
    try {
      await authorizeAboutRelationship(ctx, { capability: BATCH_CAPABILITY, relationship: members.get(id)!.row, classes: ['employment'] });
      allowed.push(id);
    }
    catch (error) {
      if (!collect || !(error instanceof HuvelaError) || (error.code !== 'no_access' && error.code !== 'no_permission')) throw error;
      excluded.push(id);
    }
  }
  return { allowed, excluded };
}

/**
 * Proposes a batch: a Movement type, an effective date, a reason, and either a filter with common
 * values or rows with their own values. Membership is frozen now. Returns the preview; findings do
 * not stop a draft, they stop its submission. Named relationships outside the author's population
 * are refused; a filter's matches the author may not change (oneself) are left out and listed.
 */
export const proposeBatch = defineCommand('people.proposeBatch', async (ctx, input: ProposeBatchInput): Promise<ProposeResult> => {
  requireManage(ctx);
  if (!isBatchMovementType(input.type)) throw refuse('invalid_input', 'type_not_batchable', ['type']);
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  const reasonCode = await checkReason(ctx, input.reasonCode, effectiveDate);
  const byRows = input.rows !== undefined && input.rows !== null;
  if (byRows === (input.filter !== undefined && input.filter !== null)) throw refuse('invalid_input', 'filter_or_rows', ['filter']);
  let rows: DraftBatchInput['rows'];
  let excluded: Id[] = [];
  if (byRows) {
    const named = input.rows!.map(row => row.relationshipId);
    const { outside } = freezeMembership(named, await reachable(ctx, named));
    if (outside.length > 0) throw refuse('domain_rule_violated', 'outside_population', ['rows'], { count: outside.length });
    await authorizeMembers(ctx, named, false);
    rows = input.rows!.map(row => ({ relationshipId: row.relationshipId, changes: row.changes }));
  }
  else {
    const filter = input.filter!;
    const named = filter.relationshipIds ?? [];
    if (named.length > 0) {
      const { outside } = freezeMembership(named, await reachable(ctx, named));
      if (outside.length > 0) throw refuse('domain_rule_violated', 'outside_population', ['filter', 'relationshipIds'], { count: outside.length });
    }
    const matched = await matchFilter(ctx, filter, effectiveDate);
    const checked = await authorizeMembers(ctx, matched, true);
    excluded = checked.excluded;
    if (Object.keys(input.common ?? {}).length === 0) throw refuse('invalid_input', 'common_required', ['common']);
    rows = checked.allowed.map(relationshipId => ({ relationshipId, changes: null }));
  }
  const batch = await insertBatch(ctx, {
    id: input.id ?? null,
    type: input.type,
    effectiveDate,
    reasonCode,
    source: byRows ? 'sheet' : 'filter',
    filter: byRows ? null : input.filter ?? null,
    common: byRows ? {} : input.common ?? {},
    rows,
    // A sheet's row names only what changes: it is laid over what is in force, like the common values.
    merge: byRows,
  });
  return { batch: await viewOf(ctx, batch), excluded };
});

// ---------------------------------------------------------------------------------------------
// Rows after drafting

/**
 * Removes rows from a draft batch or one being decided: their Movements are withdrawn. While the
 * batch is being decided, the case keeps the decisions already taken (removal needs no new
 * approval).
 */
export const removeBatchRows = defineCommand('people.removeBatchRows', async (ctx, input: { batchId: Id; relationshipIds: readonly Id[]; reason?: string | null }): Promise<BatchView> => {
  requireManage(ctx);
  const batch = await findBatch(ctx, input.batchId, { lock: true });
  ctx.expectVersion(batch.version);
  if (!canChangeMembership(batch.state)) throw refuse('domain_rule_violated', 'batch_not_editable', null, { state: batch.state });
  if (batch.reorganizationId) throw refuse('domain_rule_violated', 'batch_of_reorganization');
  const removing = new Set(input.relationshipIds);
  const members = batch.members.filter(id => !removing.has(id));
  const change = membershipChange(batch.members, members, batch.state);
  if (change.kind === 'none') throw refuse('invalid_input', 'nothing_to_remove', ['relationshipIds']);
  if (members.length === 0) throw refuse('domain_rule_violated', 'batch_would_be_empty', ['relationshipIds']);
  await authorizeMembers(ctx, change.removed, false);
  const leaving = open(await movementsOfBatch(ctx, batch)).filter(movement => removing.has(movement.relationshipId));
  await withdrawRows(ctx, leaving, input.reason?.trim() || 'Removed from the movement batch');
  const remaining = [...new Set([...(await membersOf(ctx, members)).values()].map(member => member.row.legalEntityId))];
  const updated = await updateBatch(ctx, batch, { members, legalEntityIds: remaining, staleMembers: batch.staleMembers.filter(id => !removing.has(id)) });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.rows_removed',
    subject: { kind: movementBatchKind, id: batch.id },
    ...(input.reason?.trim() ? { reason: input.reason.trim() } : {}),
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.members, from: batch.members.length, to: members.length }] }],
  });
  if (batch.state === 'pending') await reopen(ctx, updated);
  return viewOf(ctx, updated);
});

/**
 * Adds rows to a draft batch or one being decided: one Movement per new member, built from the
 * batch's common values or from the values given. Adding to a batch being decided starts a new
 * approval round over the whole batch.
 */
export const addBatchRows = defineCommand('people.addBatchRows', async (ctx, input: { batchId: Id; rows: readonly { relationshipId: Id; changes?: Readonly<Record<string, unknown>> | null }[] }): Promise<BatchView> => {
  requireManage(ctx);
  const batch = await findBatch(ctx, input.batchId, { lock: true });
  ctx.expectVersion(batch.version);
  if (!canChangeMembership(batch.state)) throw refuse('domain_rule_violated', 'batch_not_editable', null, { state: batch.state });
  if (batch.reorganizationId) throw refuse('domain_rule_violated', 'batch_of_reorganization');
  const named = input.rows.map(row => row.relationshipId);
  const members = [...batch.members, ...named.filter(id => !batch.members.includes(id))];
  const change = membershipChange(batch.members, members, batch.state);
  if (change.added.length === 0) throw refuse('invalid_input', 'nothing_to_add', ['rows']);
  if (members.length > MAX_BATCH_SIZE) throw refuse('domain_rule_violated', 'batch_too_large', ['rows'], { max: MAX_BATCH_SIZE });
  const { outside } = freezeMembership(change.added, await reachable(ctx, change.added));
  if (outside.length > 0) throw refuse('domain_rule_violated', 'outside_population', ['rows'], { count: outside.length });
  await authorizeMembers(ctx, change.added, false);
  const rows = input.rows.filter(row => change.added.includes(row.relationshipId)).map((row) => {
    if (!row.changes && Object.keys(batch.common).length === 0) throw refuse('invalid_input', 'row_changes_required', ['rows'], { relationshipId: row.relationshipId });
    return { relationshipId: row.relationshipId, changes: row.changes ?? null };
  });
  const { movements: added, errors } = await addMovements(ctx, batch, rows);
  const loaded = await membersOf(ctx, members);
  const updated = await updateBatch(ctx, batch, { members, legalEntityIds: [...new Set([...loaded.values()].map(member => member.row.legalEntityId))] });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.rows_added',
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.members, from: batch.members.length, to: members.length }] }],
  });
  if (batch.state === 'pending') {
    if (errors > 0) throw refuse('domain_rule_violated', 'batch_has_errors', null, { count: errors });
    await setMovements(ctx, added, { state: 'pending', approvalCaseId: batch.approvalCaseId });
    await reopen(ctx, updated);
  }
  return viewOf(ctx, updated);
});

/** A batch being decided whose members changed: a new revision of its case (fewer members keep the decisions). */
async function reopen(ctx: CommandContext, batch: BatchRow): Promise<void> {
  const result = await openCase(ctx, {
    requestType: BATCH_REQUEST_TYPE,
    subject: { kind: movementBatchKind, id: batch.id, ...(batch.legalEntityIds.length === 1 ? { legalEntityId: batch.legalEntityIds[0]! } : {}) },
    revision: revisionOf(batch.version, batch.members),
    facts: { movementType: batch.type, size: batch.members.length },
    members: batch.members,
  });
  if (result.status === 'not_coverable') throw refuse('domain_rule_violated', 'batch_not_coverable_after_change');
}

// ---------------------------------------------------------------------------------------------
// Submission and decision

/**
 * Revalidates every open Movement of a batch against what is in force now (a stale row is drafted
 * again on its current basis) and returns the findings; the batch is not submitted while any row
 * has an error.
 */
export async function revalidateBatch(ctx: CommandContext, batch: BatchRow): Promise<{ movements: MovementRow[]; errors: number }> {
  const movements = open(await movementsOfBatch(ctx, batch));
  const members = await membersOf(ctx, movements.map(movement => movement.relationshipId));
  let errors = 0;
  const out: MovementRow[] = [];
  // A batch built from common values lays them again over what is in force now, so a row whose basis moved keeps the change it was made for and nothing else.
  const common = Object.keys(batch.common);
  const now = common.length > 0 ? await valuesInForce(ctx, common, movements.map(movement => movement.relationshipId), batch.effectiveDate) : new Map<Id, Record<string, unknown>>();
  for (const movement of movements) {
    const proposed = common.length > 0 ? mergeCommon(now.get(movement.relationshipId) ?? {}, batch.common) : movement.changes;
    const { validated, findings } = await reviewProposal(ctx, { subject: members.get(movement.relationshipId)!.subject, type: batch.type, effectiveDate: batch.effectiveDate, proposed });
    errors += findings.filter(finding => finding.severity === 'error').length;
    const [row] = await ctx.tx.update(peopleMovement).set({
      changes: validated.values,
      basedOn: validated.basedOn,
      review: validated.review,
      pins: [...validated.review.used],
      state: 'draft',
      version: movement.version + 1,
    }).where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id))).returning();
    out.push(row!);
  }
  return { movements: out, errors };
}

/** Opens the case of one batch; `null` when no route covers it whole (the groups to split it into). */
async function openBatchCase(ctx: CommandContext, batch: BatchRow, movements: readonly MovementRow[]): Promise<BatchRow | readonly (readonly Id[])[]> {
  const result = await openCase(ctx, {
    requestType: BATCH_REQUEST_TYPE,
    subject: { kind: movementBatchKind, id: batch.id, ...(batch.legalEntityIds.length === 1 ? { legalEntityId: batch.legalEntityIds[0]! } : {}) },
    revision: revisionOf(batch.version, batch.members),
    facts: { movementType: batch.type, size: batch.members.length },
    members: batch.members,
  });
  if (result.status === 'not_coverable') return result.groups;
  await setMovements(ctx, movements, { state: 'pending', approvalCaseId: result.caseId });
  const updated = await updateBatch(ctx, batch, { state: 'pending', approvalCaseId: result.caseId, staleMembers: [] });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.submitted',
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: 'pending' }, peopleMovementBatch.approvalCaseId] }],
  });
  return updated;
}

/**
 * Splits a batch nobody covers whole along the groups the approvals module named: one new draft
 * batch per group, its Movements moved there; the original is closed as `split`. Each new batch is
 * submitted in turn; one that still has no route stays in draft.
 */
async function split(ctx: CommandContext, batch: BatchRow, movements: readonly MovementRow[], groups: readonly (readonly Id[])[]): Promise<BatchSummary[]> {
  const out: BatchSummary[] = [];
  for (const group of splitMembers(batch.members, groups)) {
    const id = newId();
    const loaded = await membersOf(ctx, group);
    const [child] = await ctx.tx.insert(peopleMovementBatch).values({
      id,
      organizationId: ctx.organization.id,
      type: batch.type,
      reasonCode: batch.reasonCode,
      effectiveDate: batch.effectiveDate,
      state: 'draft',
      source: batch.source,
      filter: batch.filter,
      common: batch.common,
      members: group,
      legalEntityIds: [...new Set([...loaded.values()].map(member => member.row.legalEntityId))],
      importRunId: batch.importRunId,
      reorganizationId: batch.reorganizationId,
      splitFromId: batch.id,
      requestedBy: batch.requestedBy,
    }).returning();
    const moved = movements.filter(movement => group.includes(movement.relationshipId));
    for (const movement of moved) {
      await ctx.tx.update(peopleMovement).set({ batchId: id, version: movement.version + 1 })
        .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, movement.id)));
    }
    await recordAuditEvent(ctx, {
      action: 'people.movement_batch.drafted',
      subject: { kind: movementBatchKind, id },
      changes: [{ table: peopleMovementBatch, id, fields: [peopleMovementBatch.splitFromId, peopleMovementBatch.members] }],
    });
    const opened = await openBatchCase(ctx, child!, await movementsOfBatch(ctx, child!));
    out.push(summaryOf(Array.isArray(opened) ? child! : opened as BatchRow));
  }
  await updateBatch(ctx, batch, { state: 'split' });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.split',
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: 'split' }] }],
  });
  return out;
}

/**
 * Submits a draft batch: every row revalidated (errors block), then one Approval Case over every
 * member with the batch route; when no route covers them all, the batch is split along the groups
 * the approvals module names, each part with its own case.
 */
export const submitBatch = defineCommand('people.submitBatch', async (ctx, input: { batchId: Id }): Promise<SubmitResult> => {
  requireManage(ctx);
  const batch = await findBatch(ctx, input.batchId, { lock: true });
  ctx.expectVersion(batch.version);
  if (batch.state !== 'draft') throw refuse('domain_rule_violated', 'batch_not_draft', null, { state: batch.state });
  if (batch.reorganizationId) throw refuse('domain_rule_violated', 'batch_of_reorganization');
  await authorizeMembers(ctx, batch.members, false);
  const { movements, errors } = await revalidateBatch(ctx, batch);
  if (errors > 0) throw refuse('domain_rule_violated', 'batch_has_errors', null, { count: errors });
  if (movements.length === 0) throw refuse('domain_rule_violated', 'batch_empty');
  const opened = await openBatchCase(ctx, batch, movements);
  if (!Array.isArray(opened)) return { status: 'submitted', batch: summaryOf(opened as BatchRow) };
  return { status: 'split', batches: await split(ctx, batch, movements, opened as readonly (readonly Id[])[]) };
});

/** Withdraws a draft batch or one being decided: its case is cancelled and its Movements withdrawn. */
export const withdrawBatch = defineCommand('people.withdrawBatch', async (ctx, input: { batchId: Id; reason: string }): Promise<BatchSummary> => {
  requireManage(ctx);
  const batch = await findBatch(ctx, input.batchId, { lock: true });
  ctx.expectVersion(batch.version);
  if (batch.state !== 'draft' && batch.state !== 'pending') throw refuse('domain_rule_violated', 'batch_not_withdrawable', null, { state: batch.state });
  if (batch.requestedBy !== actorOf(ctx)) await authorizeMembers(ctx, batch.members, false);
  if (batch.reorganizationId) throw refuse('domain_rule_violated', 'batch_of_reorganization');
  const reason = input.reason.trim();
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  const updated = await updateBatch(ctx, batch, { state: 'withdrawn' });
  if (batch.state === 'pending' && batch.approvalCaseId) await cancelCase(ctx, { caseId: batch.approvalCaseId, reason });
  await withdrawRows(ctx, open(await movementsOfBatch(ctx, batch)), reason);
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.withdrawn',
    subject: { kind: movementBatchKind, id: batch.id },
    reason,
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: 'withdrawn' }] }],
  });
  return summaryOf(updated);
});

/**
 * Applies a batch, all or none: when any row's basis changed since it was drafted, nothing is
 * written and the batch returns to draft naming the stale rows (with `strict`, a refusal instead,
 * so a caller's transaction rolls back); otherwise every Movement is applied in this transaction and
 * `people.batch.applied.v1` is published. A Movement a fact group refuses throws, so none applies.
 */
export async function applyBatch(ctx: CommandContext, batch: BatchRow, options: { strict?: boolean } = {}): Promise<{ readonly applied: boolean; readonly stale: readonly Id[]; readonly batch: BatchRow }> {
  const movements = open(await movementsOfBatch(ctx, batch));
  const current = await rowsInForce(ctx, movements);
  const verdict = stateAfterApproval(movements.map(movement => ({ relationshipId: movement.relationshipId, stale: isStale(movement, current.get(movement.id) ?? {}) })));
  if (verdict.state === 'draft') {
    if (options.strict) throw refuse('domain_rule_violated', 'batch_stale', null, { count: verdict.stale.length });
    await setMovements(ctx, movements.filter(movement => verdict.stale.includes(movement.relationshipId)), { state: 'stale' });
    await setMovements(ctx, movements.filter(movement => !verdict.stale.includes(movement.relationshipId)), { state: 'draft' });
    const returned = await updateBatch(ctx, batch, { state: 'draft', staleMembers: verdict.stale });
    await recordAuditEvent(ctx, {
      action: 'people.movement_batch.returned_stale',
      subject: { kind: movementBatchKind, id: batch.id },
      changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: 'draft' }, peopleMovementBatch.staleMembers] }],
    });
    return { applied: false, stale: verdict.stale, batch: returned };
  }
  // Each row goes through the engine's apply path for an approved Movement (Documents, the
  // Acceptances the pack requires, the write, the person told). A fact group that refuses a row
  // throws, so the deciding transaction rolls back and no row is applied.
  for (const movement of movements) await applyApproved(ctx, movement);
  const applied = await updateBatch(ctx, batch, { state: 'applied', appliedAt: ctx.clock.now(), staleMembers: [] });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.applied',
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: 'applied' }] }],
  });
  await publish(ctx, batchApplied, {
    subject: { kind: movementBatchKind, id: batch.id },
    data: {
      batchId: batch.id,
      type: batch.type,
      effectiveDate: batch.effectiveDate,
      movementIds: movements.map(movement => movement.id),
      legalEntityIds: [...batch.legalEntityIds],
      reorganizationId: batch.reorganizationId,
    },
  });
  return { applied: true, stale: [], batch: applied };
}

/** What another area's decided batch carries: the rows it approved, all of one Movement type, date and reason. */
export interface DecidedBatchInput {
  /** A chosen id (the demo); a new one otherwise. */
  readonly id?: Id | null;
  readonly type: BatchMovementType;
  readonly effectiveDate: LocalDate;
  /** A code of the `people.movement_reason` Catalog. */
  readonly reasonCode: string;
  /** Each relationship with the values that change, laid over what is in force on the date. */
  readonly rows: readonly BatchRowInput[];
  /** The other area's Approval Case that decided it, recorded on the batch and its Movements; `null` in the demo load only. */
  readonly caseId: Id | null;
}

export type DecidedBatchResult
  = | { readonly status: 'applied'; readonly batchId: Id; readonly movementIds: Readonly<Record<string, Id>> }
    | { readonly status: 'refused'; readonly relationshipIds: readonly Id[] };

/**
 * Drafts and applies, in one step and all or none, a batch whose decision another area's record
 * holds (ADR 0170: `pay`'s Collective Adjustment, approved through its own Approval Case with an HR
 * stage and a payroll approver stage; ADR 0062 point 4: it stays a Movement Batch). Every row is
 * reviewed first, with the reason, exactly as a proposed batch is; when any row has an error nothing
 * is written and the refused relationships are named, so the caller can return its record to its
 * author. Otherwise the batch is drafted on what is in force now (so it cannot be stale), linked to
 * the deciding case and applied through the same path an approved batch takes.
 *
 * Access: the caller's own record and case are the authority, checked by the caller inside its own
 * command (the decider of its case, or its own Host Permission); no route exposes this.
 */
export async function applyDecidedBatch(ctx: CommandContext, input: DecidedBatchInput): Promise<DecidedBatchResult> {
  if (!isBatchMovementType(input.type)) throw refuse('invalid_input', 'type_not_batchable', ['type']);
  if (input.caseId === null && !isDemoLoad(ctx.operation)) {
    throw new TypeError('A decided batch names the case that decided it, except in the demo load');
  }
  const effectiveDate = LocalDate.parse(input.effectiveDate);
  const reasonCode = await checkReason(ctx, input.reasonCode, effectiveDate);
  const ids = input.rows.map(row => row.relationshipId);
  if (new Set(ids).size !== ids.length) throw refuse('invalid_input', 'duplicate_row', ['rows']);
  const members = await membersOf(ctx, ids);
  const codes = [...new Set(input.rows.flatMap(row => Object.keys(row.changes)))];
  const before = await valuesInForce(ctx, codes, ids, effectiveDate);
  const refused: Id[] = [];
  for (const row of input.rows) {
    const proposed = mergeCommon(before.get(row.relationshipId) ?? {}, row.changes);
    const { findings } = await reviewProposal(ctx, { subject: members.get(row.relationshipId)!.subject, type: input.type, effectiveDate, proposed, reasonCode });
    if (findings.some(finding => finding.severity === 'error')) refused.push(row.relationshipId);
  }
  if (refused.length > 0) return { status: 'refused', relationshipIds: refused };
  let batch = await insertBatch(ctx, {
    id: input.id ?? null,
    type: input.type,
    effectiveDate,
    reasonCode,
    source: 'sheet',
    rows: input.rows.map(row => ({ relationshipId: row.relationshipId, changes: row.changes })),
    merge: true,
  });
  if (input.caseId !== null) {
    await setMovements(ctx, await movementsOfBatch(ctx, batch), { approvalCaseId: input.caseId });
    batch = await updateBatch(ctx, batch, { approvalCaseId: input.caseId });
  }
  const { batch: applied } = await applyBatch(ctx, await findBatch(ctx, batch.id, { lock: true }), { strict: true });
  const movementIds = Object.fromEntries((await movementsOfBatch(ctx, applied)).map(movement => [movement.relationshipId, movement.id]));
  return { status: 'applied', batchId: applied.id, movementIds };
}

/**
 * The batch Request Type's effect, in the deciding transaction: approval applies the batch (or
 * returns it to draft when a row went stale); rejection rejects every Movement; a return sends the
 * batch back to its author as a draft; anything else withdraws it. A case that is not the batch's
 * current one, or a batch its author already withdrew, is left alone.
 */
export async function resolveBatch(ctx: CommandContext, resolution: Resolution): Promise<void> {
  const batch = await findBatch(ctx, resolution.subject.id, { lock: true });
  if (batch.approvalCaseId !== resolution.caseId || batch.state !== 'pending') return;
  if (resolution.state === 'approved') {
    await applyBatch(ctx, batch);
    return;
  }
  const next = stateAfterResolution(resolution.state);
  const movementState: MovementState = next === 'draft' ? 'draft' : next === 'rejected' ? 'rejected' : 'withdrawn';
  await setMovements(ctx, open(await movementsOfBatch(ctx, batch)), { state: movementState });
  await updateBatch(ctx, batch, { state: next });
  await recordAuditEvent(ctx, {
    action: `people.movement_batch.${next === 'draft' ? 'returned' : next}`,
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.state, from: batch.state, to: next }] }],
  });
}

// ---------------------------------------------------------------------------------------------
// Reads

/** The access diff of a batch that changes units: which Grants limited to units start or stop reaching its members. */
async function batchAccessDiff(ctx: OperationContext, batch: BatchRow, movements: readonly MovementRow[], members: ReadonlyMap<Id, Member>): Promise<{ diff: AccessDiff | null; unitNames: Record<string, string> }> {
  const changing = movements.filter(movement => 'assignment' in movement.changes);
  if (changing.length === 0) return { diff: { changes: [], closingUnitGrants: [] }, unitNames: {} };
  const grants = await unitGrants(ctx);
  const units = await unitsOn(ctx, batch.effectiveDate);
  const unitNames = Object.fromEntries(units.names);
  if (grants === null) return { diff: null, unitNames };
  const ids = changing.map(movement => movement.relationshipId);
  const before = await assignedUnits(ctx, ids, LocalDate.addDays(batch.effectiveDate, -1));
  const placed = (unitId: Id | null, id: Id): Placed => ({ unitId, legalEntityId: members.get(id)!.row.legalEntityId });
  const diff = accessDiff({
    grants,
    before: { parents: units.parents, placement: new Map(ids.map(id => [id, placed(before.get(id) ?? null, id)])) },
    after: {
      parents: units.parents,
      placement: new Map(changing.map(movement => [movement.relationshipId, placed((movement.changes.assignment as { unitId?: Id | null } | undefined)?.unitId ?? null, movement.relationshipId)])),
    },
    closingUnitIds: [],
  });
  return { diff, unitNames };
}

/** The filter as the viewer may see it: people it named outside the viewer's population are left out. */
function visibleFilter(filter: BatchFilter | null, relationships: ReadonlySet<Id>, persons: ReadonlySet<Id>): BatchFilter | null {
  if (!filter) return null;
  return {
    ...filter,
    relationshipIds: filter.relationshipIds ? filter.relationshipIds.filter(id => relationships.has(id)) : null,
    personIds: filter.personIds ? filter.personIds.filter(id => persons.has(id)) : null,
  };
}

/** The preview of a batch for the viewer: the rows they may see, each with before and after per group and its findings. */
export async function viewOf(ctx: OperationContext, batch: BatchRow): Promise<BatchView> {
  const movements = await movementsOfBatch(ctx, batch);
  const visible = batch.members.length === 0
    ? []
    : await readAboutRelationships<{ id: Id }>(ctx, {
        capability: BATCH_CAPABILITY,
        tables: [peopleRelationship],
        describe: { view: 'movement_batch', batchId: batch.id },
        query: ({ where, select }) => ctx.tx.select({ id: peopleRelationship.id, ...select }).from(peopleRelationship)
          .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), inArray(peopleRelationship.id, [...batch.members]), where)) as unknown as Promise<{ id: Id }[]>,
      });
  const seen = new Set(visible.map(row => row.id));
  const shown = movements.filter(movement => seen.has(movement.relationshipId) && batch.members.includes(movement.relationshipId));
  const members = await membersOf(ctx, shown.map(movement => movement.relationshipId));
  const names = await displayNames(ctx, { personIds: [...members.values()].map(member => member.row.personId), purpose: 'everyday' });
  const deciding = batch.state === 'draft' || batch.state === 'pending';
  const rows: BatchRowView[] = [];
  for (const movement of shown) {
    const member = members.get(movement.relationshipId)!;
    let findings: readonly MovementFinding[] = [];
    let stale = movement.state === 'stale' || batch.staleMembers.includes(movement.relationshipId);
    let recordsOnly = movement.review?.statutory === 'unsupported';
    if (deciding && (movement.state === 'draft' || movement.state === 'pending' || movement.state === 'stale')) {
      const reviewed = await reviewProposal(ctx, { subject: member.subject, type: batch.type, effectiveDate: batch.effectiveDate, proposed: movement.changes });
      const validated = reviewed.validated;
      findings = reviewed.findings;
      recordsOnly = validated.recordsOnly;
      stale = stale || Object.keys(movement.changes).some(code => (movement.basedOn[code] ?? null) !== (validated.basedOn[code] ?? null));
    }
    const before = movement.state === 'applied' ? {} : await valuesInForce(ctx, Object.keys(movement.changes), [movement.relationshipId], LocalDate.addDays(batch.effectiveDate, -1)).then(map => map.get(movement.relationshipId) ?? {});
    const groups = Object.entries(movement.changes).map(([code, after]): BatchGroupChange => {
      const group = factGroup(code);
      return { code, labelKey: group?.labelKey ?? code, entries: group ? group.preview(before[code] ?? null, after) : [] };
    });
    rows.push({
      movementId: movement.id,
      relationshipId: movement.relationshipId,
      personId: member.row.personId,
      displayName: names.get(member.row.personId) ?? '',
      legalEntityId: member.row.legalEntityId,
      legalEntityName: member.legalEntityName,
      movementState: movement.state,
      stale,
      groups,
      findings,
      recordsOnly,
    });
  }
  const { diff, unitNames } = await batchAccessDiff(ctx, batch, shown, members);
  const route = requestType(BATCH_REQUEST_TYPE)?.defaultRoute;
  const splitInto = batch.state === 'split'
    ? (await ctx.tx.select({ id: peopleMovementBatch.id }).from(peopleMovementBatch)
        .where(and(eq(peopleMovementBatch.organizationId, ctx.organization.id), eq(peopleMovementBatch.splitFromId, batch.id)))).map(row => row.id)
    : [];
  const errors = rows.reduce((sum, row) => sum + row.findings.filter(finding => finding.severity === 'error').length, 0);
  const warnings = rows.reduce((sum, row) => sum + row.findings.filter(finding => finding.severity === 'warning').length, 0);
  const editable = canChangeMembership(batch.state) && batch.reorganizationId === null;
  return {
    ...summaryOf(batch),
    filter: visibleFilter(batch.filter, seen, new Set([...members.values()].map(member => member.row.personId))),
    common: batch.common,
    approvalCaseId: batch.approvalCaseId,
    importRunId: batch.importRunId,
    splitInto,
    rows,
    hiddenRows: batch.members.length - rows.length,
    counts: { errors, warnings, stale: rows.filter(row => row.stale).length },
    retroactive: LocalDate.compare(batch.effectiveDate, batchToday(ctx)) < 0,
    accessDiff: diff,
    unitNames,
    approvers: (route?.stages ?? []).map(stage => ({ key: stage.key, label: stage.label ?? null })),
    can: {
      submit: batch.state === 'draft' && editable && errors === 0 && rows.length > 0,
      withdraw: (batch.state === 'draft' || batch.state === 'pending') && batch.reorganizationId === null,
      editRows: editable,
    },
  };
}

/** A batch with its preview. */
export const batchDetail = defineQuery('people.batch', async (ctx, input: { batchId: Id }): Promise<BatchView> => {
  requireManage(ctx);
  return viewOf(ctx, await findBatch(ctx, input.batchId));
});

/** The batches of the Organization, newest first, optionally in one state. Counts only: rows are read in the preview. */
export const listBatches = defineQuery('people.batches', async (ctx, input: { state?: BatchState | null }): Promise<BatchSummary[]> => {
  requireManage(ctx);
  const rows = await ctx.tx.select().from(peopleMovementBatch)
    .where(and(eq(peopleMovementBatch.organizationId, ctx.organization.id), ...(input.state ? [eq(peopleMovementBatch.state, input.state)] : [])))
    .orderBy(desc(peopleMovementBatch.createdAt))
    .limit(200);
  return rows.map(summaryOf);
});
