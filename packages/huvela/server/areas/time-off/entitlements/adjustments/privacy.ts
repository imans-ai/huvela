/**
 * Processing Registry declaration of the balance-adjustment part of operation group `entitlements`
 * ("Processing Registry and retention": entitlement accounting). Spread into the group's
 * `privacy.ts`. The quantity, dates and reason are `time`; who asked is `directory`. Kept as long
 * as the payroll evidence it supports (`labour.records`); an access request gets the Person's
 * adjustments. No erase handler: like the ledger they correct, they are evidence, never proposed
 * for disposal.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../../db/schema/columns';
import type { OperationContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { timeOffBalanceAdjustment } from './schema';

async function exportAdjustments(ctx: OperationContext, personId: Id) {
  const rows = await ctx.tx.select().from(timeOffBalanceAdjustment)
    .where(and(eq(timeOffBalanceAdjustment.organizationId, ctx.organization.id), eq(timeOffBalanceAdjustment.personId, personId)))
    .orderBy(asc(timeOffBalanceAdjustment.createdAt));
  return rows.map(row => ({ kind: row.kind, state: row.state, quantity: row.quantity, effectiveOn: row.effectiveOn, useBy: row.useBy, reason: row.reason }));
}

export const privacy = [
  {
    activity: 'time-off.balance_adjustments',
    purposeKey: 'huvela.time_off_changes.privacy.balance_adjustments',
    dataClasses: ['time', 'directory'],
    tables: [timeOffBalanceAdjustment],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportAdjustments,
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
