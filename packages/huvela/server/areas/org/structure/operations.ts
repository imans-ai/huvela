/**
 * Structure operations on one effective date, in one transaction: what a Reorganization applies.
 * Each operation goes through the same checks as the single commands, in the order given, against
 * the tree as the earlier operations left it; the first refusal undoes all of them and names the
 * operation (`details.operation`). A unit created in the list is referred to by its `ref` from a
 * later operation's `parentRef`.
 */
import { and, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { publish } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { optionalText, orgUnitKind, refuse, refuseWhileUsed, structureToday } from './kinds';
import { lockOrganisationDesign } from './settings';
import { orgUnit } from './schema';
import { changeUnitOn, closeUnitOn, createUnitOn, orgUnitChanged, unitTimeline, unitValueOn } from './units';

/** Where a unit goes: an existing unit, or one created earlier in the same list. */
export type ParentRef = { readonly parentId: Id | null; readonly parentRef?: never } | { readonly parentRef: string; readonly parentId?: never };

/** Creates a unit on the effective date. */
export type CreateOperation = {
  readonly op: 'create';
  /** A name later operations use as `parentRef`. */
  readonly ref?: string;
  /** Chooses the new unit's id (the demo, import). */
  readonly newId?: Id;
  readonly name: string;
  readonly typeCode: string;
  readonly defaultCostCentreId?: Id | null;
  readonly legalEntityId?: Id | null;
} & ParentRef;

export interface RenameOperation {
  readonly op: 'rename';
  readonly unitId: Id;
  readonly name: string;
}

export type MoveOperation = { readonly op: 'move'; readonly unitId: Id } & ParentRef;

export interface CloseOperation {
  readonly op: 'close';
  readonly unitId: Id;
}

export type StructureOperation = CreateOperation | RenameOperation | MoveOperation | CloseOperation;

export interface StructureOperationsInput {
  readonly effectiveDate: LocalDate;
  readonly operations: readonly StructureOperation[];
  readonly reason?: string | null;
}

export interface StructureOperationsResult {
  readonly effectiveDate: LocalDate;
  /** The id of every unit the list created, by its `ref` (or its position when it had none). */
  readonly created: Readonly<Record<string, Id>>;
}

function parentOf(operation: ParentRef, refs: Map<string, Id>, index: number): Id | null {
  if (operation.parentRef === undefined) return operation.parentId ?? null;
  const id = refs.get(operation.parentRef);
  if (!id) throw refuse('invalid_input', 'unknown_parent_ref', ['operations', String(index), 'parentRef']);
  return id;
}

/** Names the operation a refusal came from, keeping its code and copy. */
function inOperation(error: unknown, index: number): unknown {
  if (!(error instanceof HuvelaError)) return error;
  return new HuvelaError(error.code, {
    i18nKey: error.i18nKey,
    params: { ...error.params, operation: String(index + 1) },
    message: `${error.message} (operation ${index + 1})`,
    details: { ...(typeof error.details === 'object' && error.details !== null ? error.details : {}), operation: index },
  });
}

/** Applies a list of create, rename, move and close operations dated `effectiveDate`, all or none. */
export const applyStructureOperations = defineCommand('org.applyStructureOperations', async (ctx, input: StructureOperationsInput): Promise<StructureOperationsResult> => {
  if (input.operations.length === 0) throw refuse('invalid_input', 'no_operations', ['operations']);
  await lockOrganisationDesign(ctx);
  const on = input.effectiveDate;
  const reason = optionalText(input.reason);
  const refs = new Map<string, Id>();
  const created: Record<string, Id> = {};
  for (const [index, operation] of input.operations.entries()) {
    try {
      switch (operation.op) {
        case 'create': {
          const id = await createUnitOn(ctx, {
            newId: operation.newId,
            name: operation.name,
            typeCode: operation.typeCode,
            parentId: parentOf(operation, refs, index),
            defaultCostCentreId: operation.defaultCostCentreId ?? null,
            legalEntityId: operation.legalEntityId ?? null,
            validFrom: on,
          });
          const key = operation.ref ?? String(index);
          refs.set(key, id);
          created[key] = id;
          break;
        }
        case 'rename': {
          const value = await unitValueOn(ctx, operation.unitId, on, 'unitId');
          await changeUnitOn(ctx, operation.unitId, { ...value, name: operation.name }, on, reason);
          break;
        }
        case 'move': {
          const value = await unitValueOn(ctx, operation.unitId, on, 'unitId');
          await changeUnitOn(ctx, operation.unitId, { ...value, parentId: parentOf(operation, refs, index) }, on, reason);
          break;
        }
        case 'close':
          await closeUnitOn(ctx, operation.unitId, on, reason);
          break;
      }
    }
    catch (error) {
      throw inOperation(error, index);
    }
  }
  return { effectiveDate: on, created };
});

export interface CancelStructureOperationsInput {
  readonly effectiveDate: LocalDate;
  /** The operations as they were applied. */
  readonly operations: readonly StructureOperation[];
  /** The ids of the units the operations created, by `ref` (the result of `applyStructureOperations`). */
  readonly created: Readonly<Record<string, Id>>;
  readonly reason: string;
}

/**
 * Cancels structure operations applied for a date that has not come yet (a Reorganization cancelled
 * before its date), all or none, newest first: a closed unit opens again, a rename or a move has
 * its future version cancelled, a created unit has its only version cancelled (the unit keeps its
 * id with no version, so nothing can point at it) once nothing points at it from that date. The
 * caller cancels whatever pointed at the units first (Movements, appointments).
 */
export const cancelStructureOperations = defineCommand('org.cancelStructureOperations', async (ctx, input: CancelStructureOperationsInput): Promise<void> => {
  const on = input.effectiveDate;
  if (LocalDate.compare(on, structureToday(ctx)) <= 0) throw refuse('domain_rule_violated', 'operations_already_effective', ['effectiveDate']);
  const reason = optionalText(input.reason);
  if (!reason) throw refuse('invalid_input', 'reason_required', ['reason']);
  await lockOrganisationDesign(ctx);
  const operations = [...input.operations.entries()].reverse();
  for (const [index, operation] of operations) {
    try {
      switch (operation.op) {
        case 'close': {
          const [row] = await ctx.tx.select().from(orgUnit)
            .where(and(eq(orgUnit.organizationId, ctx.organization.id), eq(orgUnit.id, operation.unitId)))
            .for('update');
          if (!row || row.closedOn !== on) break;
          await ctx.tx.update(orgUnit).set({ closedOn: null, version: sql`${orgUnit.version} + 1` }).where(eq(orgUnit.id, row.id));
          await recordAuditEvent(ctx, {
            action: 'org.unit.reopened',
            subject: { kind: orgUnitKind, id: row.id },
            reason,
            changes: [{ table: orgUnit, id: row.id, fields: [{ column: orgUnit.closedOn, from: on, to: null }] }],
          });
          await publish(ctx, orgUnitChanged, { subject: { kind: orgUnitKind, id: row.id }, data: { unitId: row.id, effectiveDate: on, change: 'changed' } });
          break;
        }
        case 'rename':
        case 'move':
          await unitTimeline.cancelFuture(ctx, { subjectId: operation.unitId, from: on, reason });
          await publish(ctx, orgUnitChanged, { subject: { kind: orgUnitKind, id: operation.unitId }, data: { unitId: operation.unitId, effectiveDate: on, change: 'changed' } });
          break;
        case 'create': {
          const id = input.created[operation.ref ?? String(index)] ?? operation.newId;
          if (!id) break;
          await refuseWhileUsed(ctx, 'unit', id, on);
          await unitTimeline.cancelFuture(ctx, { subjectId: id, from: on, reason });
          await publish(ctx, orgUnitChanged, { subject: { kind: orgUnitKind, id }, data: { unitId: id, effectiveDate: on, change: 'changed' } });
          break;
        }
      }
    }
    catch (error) {
      throw inOperation(error, index);
    }
  }
});
