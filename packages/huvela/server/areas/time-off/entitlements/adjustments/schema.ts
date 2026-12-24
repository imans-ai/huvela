/**
 * Tables of the balance-adjustment part of operation group `entitlements` of the `time-off` area,
 * in the `huvela` schema, prefixed `time_off_`. Re-exported by the group's `schema.ts`. Migration
 * `0541`.
 *
 * `time_off_balance_adjustment`: a signed correction of one Entitlement Lot asked by a holder of
 * `huvela.time_off.balances_adjust`, with its reason, decided by another holder of the leave
 * administrator profile (Request Type `time-off.balance_adjustment`) and posted as one `adjustment`
 * ledger entry when approved; or a restoration of a quantity returned to a lot already past its
 * expiry, posted at once into a new usable lot. The lot, its entries and the new lot belong to the
 * rest of the group; their ids are kept with no foreign key.
 */
import { index, integer, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';
import type { Quantity } from '../domain/quantity';

export const ADJUSTMENT_KINDS = ['adjustment', 'restoration'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

/** `pending` while the case runs; `posted` once the ledger shows it; `rejected` also when the approver returned it. */
export const ADJUSTMENT_STATES = ['pending', 'posted', 'rejected', 'withdrawn'] as const;
export type AdjustmentState = (typeof ADJUSTMENT_STATES)[number];

export const timeOffBalanceAdjustment = tenantTable('time_off_balance_adjustment', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  lotId: idColumn('lot_id').notNull(),
  absenceTypeCode: text('absence_type_code').notNull(),
  kind: enumColumn('kind', ADJUSTMENT_KINDS).notNull(),
  state: enumColumn('state', ADJUSTMENT_STATES).notNull(),
  ...classified({
    /** Signed exact decimal in the lot's unit, as text. */
    quantity: text('quantity').$type<Quantity>().notNull(),
    effectiveOn: localDateColumn('effective_on').notNull(),
    /** For a restoration: the last day the restored quantity may be used. */
    useBy: localDateColumn('use_by'),
    reason: text('reason').notNull(),
  }, 'time'),
  /** The lot a restoration created. */
  restoredLotId: idColumn('restored_lot_id'),
  approvalCaseId: idColumn('approval_case_id'),
  revision: integer('revision').notNull().default(1),
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('time_off_balance_adjustment_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('time_off_balance_adjustment_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export type BalanceAdjustmentRow = typeof timeOffBalanceAdjustment.$inferSelect;
