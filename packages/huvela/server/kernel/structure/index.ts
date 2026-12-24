/**
 * Server entry point of the `structure` kernel module: the employer structure of ADR 0004 (Legal
 * Entity, Establishment, Work Location), kept apart from management structure.
 *
 * The module's only public surface (ADR 0010). Every other module asks one question:
 *
 * - `employmentContext(ctx, { relationshipId, date })`: the Legal Entity (always known), the
 *   Establishment, Work Location and arrangement of the work setting (each may be `unknown`), their
 *   jurisdictions with the place of work, and the time zone to use (Work Location, else
 *   Establishment, else Legal Entity), flagged as a fallback when the work setting is unknown.
 * - `timeZoneFor(ctx, { legalEntityId, establishmentId?, workLocationId?, on })`: the same zone rule
 *   for a place without a relationship (a Legal Entity's scheduled work, an Establishment's calendar).
 * - `checkWorkSetting(ctx, { legalEntityId, establishmentId, workLocationId?, on })`: for the people
 *   area, before it records a work setting.
 *
 * Commands: `firstRun` (one Legal Entity and its head office from a few answers); create, change
 * and deactivate for each record; and, for import, `planLegalEntity` / `saveLegalEntity` and
 * `planEstablishment` / `saveEstablishment` by natural key (country and tax identifier; Legal
 * Entity and registration number), where the plan tells `create`, `update` and `unchanged` apart
 * before anything is written. Queries: lists, details, `structureChoices` for pickers,
 * `structureStatus`; and for the list pages `searchLegalEntities`, `searchEstablishments`,
 * `searchWorkLocations`, one page each, where a tax identifier or registration number is found with
 * or without its mask.
 *
 * Hidden: identifier validation and pack data through the Country Pack, jurisdiction and time-zone
 * resolution, single-site defaults, the Timeline of an Establishment's changing attributes, and
 * reading the work setting through the people port. Never exposed: tax allocation or any
 * one-country attribute as a column (pack data is opaque and pack-validated), a tax identifier as a
 * number, management structure.
 */
export { WORK_LOCATION_KINDS } from './schema';
export type { Address, PackData, WorkLocationKind } from './schema';
export { employerAttributesPort } from './ports';
export type { EmployerAttributesPort, PackDataAccepted, PackDataCheck, PackDataIssue, PackDataRecord, PackDataRefused } from './ports';
export { checkWorkSetting, employmentContext, employmentContextReader, timeZoneFor } from './employment-context';
export type {
  EmploymentContext, EstablishmentFacts, Jurisdiction, LegalEntityFacts, ResolvedJurisdictions, ResolvedTimeZone, TimeZoneSource,
  WorkLocationFacts,
} from './employment-context';
export {
  changeLegalEntity, createLegalEntity, deactivateLegalEntity, getLegalEntity, listLegalEntities, planLegalEntity, saveLegalEntity,
} from './legal-entities';
export type { LegalEntityInput, LegalEntityView, PlanCreate, PlanUnchanged, PlanUpdate, SavePlan, SaveResult } from './legal-entities';
export {
  changeEstablishment, createEstablishment, deactivateEstablishment, getEstablishment, listEstablishments, planEstablishment,
  saveEstablishment,
} from './establishments';
export type {
  EstablishmentAttributes, EstablishmentAttributesInput, EstablishmentDetail, EstablishmentHistoryRow, EstablishmentInput, EstablishmentView,
} from './establishments';
export { changeWorkLocation, createWorkLocation, deactivateWorkLocation, getWorkLocation, listWorkLocations } from './work-locations';
export type { WorkLocationInput, WorkLocationView } from './work-locations';
export { firstRun, identifierKindsFor, structureChoices, structureStatus } from './first-run';
export type { FirstRunInput, FirstRunResult, IdentifierChoicesView, StructureChoices, StructureStatus } from './first-run';
export { searchEstablishments, searchLegalEntities, searchWorkLocations } from './search';
export type { EstablishmentListInput, LegalEntityListInput, WorkLocationListInput } from './search';
export { registerStructure } from './registration';
export * as structureInputs from './inputs';
