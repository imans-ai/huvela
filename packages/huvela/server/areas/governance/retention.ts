/**
 * The privacy kernel's Legal Holds, disposal batches and record of processing operations, as the
 * governance screens show them (ADR 0011): with the names of the Persons and users they mention.
 * The kernel checks its own Permissions (`huvela.privacy.view` to read, `huvela.holds.manage`,
 * `huvela.privacy.manage` and `huvela.disposal.approve` to change) and keeps every rule; the commands
 * are its own, re-exported by the area's entry point.
 */
import { type OperationContext, defineQuery } from '../../kernel/http';
import type { Id } from '../../kernel/ids';
import { type DisposalBatchView, type DisposalItemView, type HoldView, disposalBatchOf, listDisposalBatches, listHolds } from '../../kernel/privacy';
import { listLegalEntities } from '../../kernel/structure';
import { personNames, userNames } from './shared';

export interface HoldItem extends HoldView {
  readonly personName: string | null;
  readonly legalEntityName: string | null;
  readonly placedByName: string | null;
  readonly liftedByName: string | null;
}

export interface DisposalItem extends DisposalItemView {
  readonly personName: string | null;
  readonly legalEntityName: string | null;
}

export interface DisposalBatchItem extends Omit<DisposalBatchView, 'items'> {
  readonly proposedByName: string | null;
  readonly approvedByName: string | null;
  readonly items: readonly DisposalItem[];
}

async function entityNames(ctx: OperationContext): Promise<ReadonlyMap<Id, string>> {
  return new Map((await listLegalEntities(ctx, {})).map(entity => [entity.id, entity.displayName]));
}

/** The Legal Holds, those in force first; lifted ones only when asked. */
export const legalHolds = defineQuery('governance.legalHolds', async (ctx, input: { includeLifted?: boolean | null }): Promise<HoldItem[]> => {
  const holds = await listHolds(ctx, { includeLifted: input.includeLifted ?? false });
  const persons = await personNames(ctx, holds.flatMap(hold => (hold.personId ? [hold.personId] : [])));
  const users = await userNames(ctx, holds.flatMap(hold => [hold.placedBy, hold.liftedBy]));
  const entities = await entityNames(ctx);
  return holds.map(hold => ({
    ...hold,
    personName: hold.personId ? persons.get(hold.personId) ?? null : null,
    legalEntityName: hold.legalEntityId ? entities.get(hold.legalEntityId) ?? null : null,
    placedByName: users.get(hold.placedBy) ?? null,
    liftedByName: hold.liftedBy ? users.get(hold.liftedBy) ?? null : null,
  }));
});

async function named(ctx: OperationContext, batches: readonly DisposalBatchView[]): Promise<DisposalBatchItem[]> {
  const persons = await personNames(ctx, batches.flatMap(batch => batch.items.map(item => item.personId)));
  const users = await userNames(ctx, batches.flatMap(batch => [batch.proposedBy, batch.approvedBy]));
  const entities = await entityNames(ctx);
  return batches.map(batch => ({
    ...batch,
    proposedByName: batch.proposedBy ? users.get(batch.proposedBy) ?? null : null,
    approvedByName: batch.approvedBy ? users.get(batch.approvedBy) ?? null : null,
    items: batch.items.map(item => ({
      ...item,
      personName: persons.get(item.personId) ?? null,
      legalEntityName: entities.get(item.legalEntityId) ?? null,
    })),
  }));
}

/** The disposal batches, open ones first; executed ones only when asked. */
export const disposalBatches = defineQuery('governance.disposalBatches', async (ctx, input: { includeExecuted?: boolean | null }): Promise<DisposalBatchItem[]> =>
  named(ctx, await listDisposalBatches(ctx, { includeExecuted: input.includeExecuted ?? false })),
);

/** One disposal batch with its records and their outcomes. */
export const disposalBatch = defineQuery('governance.disposalBatch', async (ctx, input: { id: Id }): Promise<DisposalBatchItem> => {
  const [found] = await named(ctx, [await disposalBatchOf(ctx, { id: input.id })]);
  return found!;
});
