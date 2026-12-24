/**
 * Operation group `employer` of the `pay` area, server side: Employer Pay Settings and Tax
 * Allocations. Re-exported by the area's entry point.
 *
 * - `saveEmployerSettings` / `employerSettings` (per Legal Entity and Establishment, versioned by
 *   period), `saveTaxAllocation` / `taxAllocations`, `employerRecords` (the pack's descriptions):
 *   Organization settings, checked at the route by Host Permission.
 * - `overrideTaxAllocation` (a relationship's own allocation, through the access module) and
 *   `taxAllocationFor` (stable: the override, else the Establishment's default).
 *
 * Hidden: one default per Establishment, the pack's part, the fallback to the default.
 */
export {
  employerRecords, employerScopeKind, employerSettings, employerSettingsTimeline, overrideTaxAllocation, overridesOf, saveEmployerSettings, saveTaxAllocation,
  taxAllocationFor, taxAllocationKind, taxAllocations,
} from './employer';
export type { EmployerRecordsView, EmployerSettingsView, SaveEmployerSettingsInput, SaveTaxAllocationInput, TaxAllocationFor, TaxAllocationView } from './employer';
export { EMPLOYER_SCOPES } from './schema';
export type { EmployerScope } from './schema';
export { registerPayEmployer } from './registration';
export * as payEmployerInputs from './inputs';
