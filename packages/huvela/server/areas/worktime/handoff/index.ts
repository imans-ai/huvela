/**
 * Operation group `handoff` of the `worktime` area, server side, re-exported by the area's entry
 * point.
 *
 * Payroll reads `handoff`, `handoffById` and `handoffDiff` and records `acceptHandoff`; the outbox
 * event `worktime.handoff.issued.v1` only announces a revision. For an external payroll:
 * `saveExportProfile`, `exportProfile`, `exportHandoff` (a CSV, logged, never a statutory file).
 * Revisions are issued by `closeSheets`, in its transaction.
 *
 * Hidden: which quantities are additive (partition) and which are overlays, the grouping by
 * dimensions, premiums and origin, Carried Differences with their origin competence, quantities
 * outside the reader's population, the CSV layout and its reconciliation totals.
 */
export { acceptHandoff, exportHandoff, exportProfile, handoff, handoffById, handoffDiff, handoffs, saveExportProfile } from './handoffs';
export { acceptPayrollHandoff, handoffsForPayroll, quantitiesForPayroll } from './handoffs';
export type { ExportProfileView, HandoffDetail, HandoffFile, HandoffView, TimeQuantityView } from './handoffs';
export { handoffIssued } from './events';
export { exportProfileKind, handoffKind } from './kinds';
export {
  BANK_KINDS as HANDOFF_BANK_KINDS, DEFICIT_KINDS as HANDOFF_DEFICIT_KINDS, OVERLAY_KINDS as HANDOFF_OVERLAY_KINDS, PACK_KINDS as HANDOFF_PACK_KINDS,
  PARTITION_KINDS as HANDOFF_PARTITION_KINDS,
} from './domain/quantities';
export type { DiffRow, QuantityOrigin, QuantityUnit } from './domain/quantities';
export type { Dimensions, ProfileMapping } from './schema';
export { registerHandoff } from './registration';
export * as handoffInputs from './inputs';
