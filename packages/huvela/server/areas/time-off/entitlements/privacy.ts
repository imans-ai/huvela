/**
 * Processing Registry declarations of operation group `entitlements` of the `time-off` area:
 * entitlement accounting, the lots, the ledger, reservations and the policy assignments; classes
 * `time` (quantities and dates) and `directory` (who recorded an entry or wrote a policy version).
 * Default basis: legal obligation where the pack says so, the contract otherwise; kept as long as
 * the payroll evidence it supports (the pack's labour records rule).
 *
 * The export handler returns a Person's lots with their entries. No erase handler: the ledger is
 * immutable evidence of what the payroll paid, kept with the personnel record like the absences it
 * draws on, so the activity is never proposed for disposal. Policies and their versions are about
 * no Person; they are listed for the `directory` class of their author.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { privacy as adjustments } from './adjustments/privacy';
import {
  timeOffAssignmentSlot, timeOffEntitlementLot, timeOffLedgerEntry, timeOffLotReservation, timeOffPolicy, timeOffPolicyAssignment, timeOffPolicyVersion,
} from './schema';

async function exportAccounting(ctx: OperationContext, personId: Id) {
  const lots = await ctx.tx.select().from(timeOffEntitlementLot)
    .where(and(eq(timeOffEntitlementLot.organizationId, ctx.organization.id), eq(timeOffEntitlementLot.personId, personId)));
  const entries = lots.length === 0
    ? []
    : await ctx.tx.select().from(timeOffLedgerEntry)
        .where(and(eq(timeOffLedgerEntry.organizationId, ctx.organization.id), inArray(timeOffLedgerEntry.lotId, lots.map(lot => lot.id))));
  return lots.map(lot => ({ ...lot, entries: entries.filter(entry => entry.lotId === lot.id) }));
}

export const privacy = [
  {
    activity: 'time-off.entitlement_accounting',
    purposeKey: 'huvela.time_off_entitlements.privacy.entitlement_accounting',
    dataClasses: ['time', 'directory'],
    tables: [timeOffEntitlementLot, timeOffLedgerEntry, timeOffLotReservation, timeOffAssignmentSlot, timeOffPolicyAssignment, timeOffPolicy, timeOffPolicyVersion],
    legalBasis: 'contract',
    retention: 'labour.records',
    export: exportAccounting,
  },
  ...adjustments,
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
