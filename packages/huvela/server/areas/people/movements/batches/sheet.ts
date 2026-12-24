/**
 * The changes sheet (ADR 0018): after go-live, a spreadsheet of changes to existing relationships,
 * registered with the `import` kernel for runs in `changes` mode. A run of it writes no fact:
 * committing it drafts one Movement Batch for the run, one Movement per row, which then goes
 * through the same preview, submission and approval as a batch built from a filter. There is no way
 * to write a Timeline from a spreadsheet without a batch.
 *
 * A row names the relationship by its Legal Entity (tax id or name) and Registration Number, and only
 * the fields that change (unit, Job, Cost Centre, manager, work arrangement); the rest of each group
 * is taken from what is in force on the effective date, so the Movement still carries absolute
 * values. Every row of a run shares the Movement type, the effective date and the reason: a batch has
 * one of each.
 */
import { and, eq } from 'drizzle-orm';
import { listCostCentres, listJobs, unitTree } from '../../../org';
import { recordAuditEvent } from '../../../../kernel/audit';
import { type OperationContext, defineCommand } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { type RowIssue, type RowPlan, type SheetContext, type SheetDefinition, type StagedRow, commandStep, planRows } from '../../../../kernel/import';
import { WORK_ARRANGEMENTS } from '../../../../kernel/people-port';
import { listLegalEntities } from '../../../../kernel/structure';
import { LocalDate } from '../../../../kernel/time';
import { movementKind } from '../../relationships/core/kinds';
import { peopleMovement, peopleRelationship } from '../../relationships/core/schema';
import { appendRow, dropRow, findBatch, insertBatch } from './batches';
import { BATCH_MOVEMENT_TYPES, type BatchMovementType } from './domain/batches';
import { refuse } from './errors';
import { movementBatchKind } from './kinds';
import { peopleMovementBatch } from './schema';

export const CHANGES_SHEET = 'people.movement-changes';

const HEADER = 'huvela.people.movements_batches.sheet.columns';

/** The columns that carry a change; a row needs at least one. */
const CHANGE_COLUMNS = ['unit', 'job_code', 'cost_centre_code', 'manager_registration_number', 'arrangement'] as const;

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const fold = (value: string): string => value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const digits = (value: string): string => value.replace(/\D/g, '');

/** What one row stages: the relationship and the fields that change, by group. */
export interface StageRowInput {
  readonly runId: Id;
  readonly type: BatchMovementType;
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string | null;
  readonly relationshipId: Id;
  readonly changes: Readonly<Record<string, unknown>>;
}

/**
 * Stages one row of a changes run: the run's draft batch (created by its first row) gains the
 * relationship with a draft Movement. Writes no fact.
 */
export const stageBatchRow = defineCommand('people.stageBatchRow', async (ctx, input: StageRowInput): Promise<{ batchId: Id; movementId: Id; version: number }> => {
  const [relationship] = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.id, input.relationshipId)))
    .limit(1);
  if (!relationship) throw refuse('invalid_input', 'unknown_relationship', ['registration_number']);
  // The import kernel's jobs run as a machine: who may change these people is checked when the
  // batch is submitted (every member is authorized then), and nothing is written before.
  const [existing] = await ctx.tx.select().from(peopleMovementBatch)
    .where(and(eq(peopleMovementBatch.organizationId, ctx.organization.id), eq(peopleMovementBatch.importRunId, input.runId), eq(peopleMovementBatch.state, 'draft')))
    .limit(1)
    .for('update');
  if (!existing) {
    const batch = await insertBatch(ctx, {
      type: input.type,
      effectiveDate: input.effectiveDate,
      reasonCode: input.reasonCode,
      source: 'sheet',
      rows: [{ relationshipId: input.relationshipId, changes: null }],
      common: input.changes,
      importRunId: input.runId,
    });
    const [movement] = await ctx.tx.select().from(peopleMovement)
      .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.batchId, batch.id)))
      .limit(1);
    // A sheet's batch has no common values: each row brought its own.
    await ctx.tx.update(peopleMovementBatch).set({ common: {} }).where(eq(peopleMovementBatch.id, batch.id));
    return { batchId: batch.id, movementId: movement!.id, version: movement!.version };
  }
  if (existing.type !== input.type || existing.effectiveDate !== input.effectiveDate) throw refuse('invalid_input', 'sheet_rows_disagree', ['movement_type']);
  const { batch, movement } = await appendRow(ctx, existing, { relationshipId: input.relationshipId, changes: input.changes });
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.rows_added',
    subject: { kind: movementBatchKind, id: batch.id },
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.members, from: existing.members.length, to: batch.members.length }] }],
  });
  return { batchId: batch.id, movementId: movement.id, version: movement.version };
});

/** Undoes a staged row when its run is reverted: the Movement is withdrawn and leaves the batch. */
export const unstageBatchRow = defineCommand('people.unstageBatchRow', async (ctx, input: { runId: Id; movementId: Id }): Promise<void> => {
  const [movement] = await ctx.tx.select().from(peopleMovement)
    .where(and(eq(peopleMovement.organizationId, ctx.organization.id), eq(peopleMovement.id, input.movementId)))
    .limit(1)
    .for('update');
  if (!movement || !movement.batchId) throw refuse('invalid_input', 'unknown_movement');
  ctx.expectVersion(movement.version);
  const batch = await findBatch(ctx, movement.batchId, { lock: true });
  if (batch.importRunId !== input.runId) throw refuse('invalid_input', 'unknown_movement');
  const updated = await dropRow(ctx, batch, movement, 'import run reverted');
  await recordAuditEvent(ctx, {
    action: 'people.movement_batch.rows_removed',
    subject: { kind: movementBatchKind, id: batch.id },
    reason: 'import run reverted',
    changes: [{ table: peopleMovementBatch, id: batch.id, fields: [{ column: peopleMovementBatch.members, from: batch.members.length, to: updated.members.length }] }],
  });
});

interface Lookups {
  readonly entities: readonly { id: Id; taxId: string; names: readonly string[] }[];
  readonly units: ReadonlyMap<string, readonly Id[]>;
  readonly jobs: ReadonlyMap<string, Id>;
  readonly centres: ReadonlyMap<string, Id>;
}

async function lookups(ctx: OperationContext, on: LocalDate): Promise<Lookups> {
  const entities = (await listLegalEntities(ctx, {})).map(entity => ({
    id: entity.id,
    taxId: digits(entity.taxId),
    names: [fold(entity.legalName), fold(entity.displayName)],
  }));
  const units = new Map<string, Id[]>();
  for (const unit of (await unitTree(ctx, { on })).units) units.set(fold(unit.name), [...(units.get(fold(unit.name)) ?? []), unit.id]);
  const jobs = new Map((await listJobs(ctx, { on })).map(job => [fold(job.code), job.id]));
  const centres = new Map((await listCostCentres(ctx, { on })).map(centre => [fold(centre.code), centre.id]));
  return { entities, units, jobs, centres };
}

const issue = (column: string | null, rule: string): RowIssue => ({ column, code: `huvela.people.movements_batches.sheet.issues.${rule}`, severity: 'error' });

/** The relationship a row names and the fields it changes, or the row's issues. */
async function resolveRow(ctx: OperationContext, row: StagedRow, found: Lookups): Promise<{ relationshipId: Id; personId: Id; legalEntityId: Id; changes: Record<string, unknown> } | { issues: RowIssue[] }> {
  const issues: RowIssue[] = [];
  const entityText = text(row.values.legal_entity) ?? '';
  const entity = found.entities.find(item => (digits(entityText) !== '' && item.taxId === digits(entityText)) || item.names.includes(fold(entityText)));
  if (!entity) return { issues: [issue('legal_entity', 'unknown_legal_entity')] };
  const number = text(row.values.registration_number) ?? '';
  const [relationship] = await ctx.tx.select().from(peopleRelationship)
    .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.legalEntityId, entity.id), eq(peopleRelationship.registrationNumber, number)))
    .limit(1);
  if (!relationship || relationship.recordState !== 'confirmed') return { issues: [issue('registration_number', 'unknown_registration_number')] };
  const changes: Record<string, unknown> = {};
  const unit = text(row.values.unit);
  const job = text(row.values.job_code);
  if (unit || job) {
    const assignment: Record<string, unknown> = {};
    if (unit) {
      const ids = found.units.get(fold(unit)) ?? [];
      if (ids.length === 1) assignment.unitId = ids[0];
      else issues.push(issue('unit', ids.length === 0 ? 'unknown_unit' : 'ambiguous_unit'));
    }
    if (job) {
      const id = found.jobs.get(fold(job));
      if (id) assignment.jobId = id;
      else issues.push(issue('job_code', 'unknown_job'));
    }
    changes.assignment = assignment;
  }
  const centre = text(row.values.cost_centre_code);
  if (centre) {
    const id = found.centres.get(fold(centre));
    if (id) changes.cost_allocation = { shares: [{ costCentreId: id, share: '1' }] };
    else issues.push(issue('cost_centre_code', 'unknown_cost_centre'));
  }
  const manager = text(row.values.manager_registration_number);
  if (manager) {
    const [line] = await ctx.tx.select({ id: peopleRelationship.id }).from(peopleRelationship)
      .where(and(eq(peopleRelationship.organizationId, ctx.organization.id), eq(peopleRelationship.legalEntityId, entity.id), eq(peopleRelationship.registrationNumber, manager)))
      .limit(1);
    if (line) changes.reporting_line = { mode: 'explicit', managerRelationshipId: line.id };
    else issues.push(issue('manager_registration_number', 'unknown_manager'));
  }
  const arrangement = text(row.values.arrangement);
  if (arrangement) changes.work_setting = { arrangement };
  if (!CHANGE_COLUMNS.some(code => text(row.values[code]) !== null)) issues.push(issue(null, 'no_change'));
  if (issues.length > 0) return { issues };
  return { relationshipId: relationship.id, personId: relationship.personId, legalEntityId: entity.id, changes };
}

export const changesSheet: SheetDefinition = {
  code: CHANGES_SHEET,
  module: 'people',
  labelKey: 'huvela.people.movements_batches.sheet.label',
  modes: ['changes'],
  columns: [
    { code: 'legal_entity', type: 'text', dataClass: null, required: true, headerKey: `${HEADER}.legal_entity`, maxLength: 200 },
    { code: 'registration_number', type: 'text', dataClass: 'employment', required: true, headerKey: `${HEADER}.registration_number`, maxLength: 40 },
    { code: 'movement_type', type: 'option', dataClass: 'employment', required: true, headerKey: `${HEADER}.movement_type`, options: BATCH_MOVEMENT_TYPES },
    { code: 'effective_date', type: 'date', dataClass: 'employment', required: true, headerKey: `${HEADER}.effective_date` },
    { code: 'reason', type: 'text', dataClass: 'employment', headerKey: `${HEADER}.reason`, maxLength: 64 },
    { code: 'unit', type: 'text', dataClass: 'employment', headerKey: `${HEADER}.unit`, maxLength: 200 },
    { code: 'job_code', type: 'text', dataClass: 'employment', headerKey: `${HEADER}.job_code`, maxLength: 40 },
    { code: 'cost_centre_code', type: 'text', dataClass: 'employment', headerKey: `${HEADER}.cost_centre_code`, maxLength: 40 },
    { code: 'manager_registration_number', type: 'text', dataClass: 'employment', headerKey: `${HEADER}.manager_registration_number`, maxLength: 40 },
    { code: 'arrangement', type: 'option', dataClass: 'employment', headerKey: `${HEADER}.arrangement`, options: WORK_ARRANGEMENTS },
  ],
  matchKeys: ['legal_entity', 'registration_number'],

  /** Every row of a run shares the type, the date and the reason of the first row: a batch has one of each. */
  async validate(_ctx, rows) {
    const first = rows[0];
    if (!first) return [];
    const out: { row: StagedRow; issue: RowIssue }[] = [];
    for (const row of rows.slice(1)) {
      for (const column of ['movement_type', 'effective_date', 'reason'] as const) {
        if ((row.values[column] ?? null) !== (first.values[column] ?? null)) out.push({ row, issue: issue(column, 'rows_disagree') });
      }
    }
    return out;
  },

  async plan(ctx, rows, context: SheetContext): Promise<readonly RowPlan[]> {
    const first = rows[0];
    const on = typeof first?.values.effective_date === 'string' ? LocalDate.parse(first.values.effective_date) : context.cutoverDate;
    const found = await lookups(ctx, on);
    return planRows(rows, async (row) => {
      const resolved = await resolveRow(ctx, row, found);
      if ('issues' in resolved) return { issues: resolved.issues };
      const input: StageRowInput = {
        runId: context.runId,
        type: row.values.movement_type as BatchMovementType,
        effectiveDate: LocalDate.parse(String(row.values.effective_date)),
        reasonCode: text(row.values.reason),
        relationshipId: resolved.relationshipId,
        changes: resolved.changes,
      };
      return {
        action: 'create',
        step: commandStep(stageBatchRow, input, { created: result => ({ kind: movementKind, id: result.movementId, version: result.version }) }),
        subject: { personId: resolved.personId, legalEntityId: resolved.legalEntityId },
      };
    });
  },

  undo(record, context) {
    return commandStep(unstageBatchRow, { runId: context.runId, movementId: record.id }, { options: { expectedVersion: record.version ?? 0 } });
  },
};
