/**
 * Operation group `structure` of the `org` area, server side (ADR 0016, ADR 0017): the shape of the
 * Organization over time. Re-exported by the area's entry point. It stores no reference to a person
 * and never imports `people`.
 *
 * Commands
 * - `saveUnit`: create a unit (no `id`) or save a version of one: parent, type (Catalog
 *   `org.unit_type`), name, default Cost Centre, optional Legal Entity restriction, from
 *   `validFrom`, as a Change or a Correction. `closeUnit` closes it on a date.
 * - `saveJob`: create a Job or save a version: code, title, description, usable as a Function, Job
 *   Family and Job Level, the structured job description, pack attributes, whether it is visible
 *   internally (visible by default), optional Legal Entity restriction. `deactivateJob` stops
 *   offering it.
 * - `saveJobFamily`, `saveJobLevel`: families with an optional family group (two tiers at most),
 *   levels on a closed Career Track with a rank unique in it, both retired by an end date;
 *   `generateLadder` drafts one Job per level of a family, all or none.
 * - `saveCostCentre`: create or change a Cost Centre (code unique per Organization, optional parent
 *   and Legal Entity restriction, active dates).
 * - `applyStructureOperations`: create, rename, move and close units on one date, all or none (for
 *   a Reorganization).
 * - Company Values: the Catalog kind `org.company_value` (`companyValue`), edited with the
 *   Catalog's commands on its Catalog page.
 * - `saveOrgSettings` (default reporting mode), `setPositionManagement`, and
 *   `lockOrganisationDesign`, which every edit of the organisation design (the tree here, the
 *   reporting graph in `people`) takes first.
 *
 * Queries
 * - `unitTree(ctx, { on?, legalEntityId? })`, `getUnit`, `unitDescendants(ctx, { unitIds, on })` and
 *   `unitDescendantsWhere(ctx, { unitIds, on, column })` (a predicate for another module's list).
 * - `resolveStructure(ctx, { on, unitIds?, jobIds?, costCentreIds? })`: labels and standing in one
 *   call. `checkPlacement(ctx, { legalEntityId, on, unitId?, jobId?, functionJobId?, costAllocation? })`:
 *   the typed refusal for an assignment or allocation that cannot be recorded.
 * - `listJobs` (filters: `usableAsFunction`, `includeInactive`, `internallyVisible`), `getJob`, `jobAttributeSchemas`, `listCostCentres`, `orgChoices` (pickers),
 *   `orgSettings`.
 * - `listJobFamilies`, `listJobLevels`, and `jobArchitecture(ctx, { id, on })` /
 *   `jobArchitectures(ctx, { jobIds, date })`: family, group, level, track, ranks and the typical
 *   next Jobs, each with whether it is visible internally, for compensation, recruiting, career and
 *   analytics; `occupationGroups(ctx, { jobIds, date, legalEntityId })`: the pack's occupation
 *   group of each Job (Brazil: the CBO family).
 * - `companyValueReference(ctx, { code })`: what a record stores when it newly cites a Company
 *   Value (its code and the label shown now); a retired value is refused.
 *
 * Import sheets (registered from the group's composition part): `org.job_families`,
 * `org.job_levels` and `org.job_architecture` (the family, level and description of existing Jobs).
 *
 * Ports (in `./ports.ts`): `org.attributes` for the packs; `registerOrgUsage` for `people`. Event:
 * `orgUnitChanged` (`org.unit.changed.v1`).
 *
 * Hidden: tree validity over time (cycles over the whole affected interval, a parent open on every
 * date, the Legal Entity restriction of parents and children), closing and deactivation rules
 * through the usage port, the version Timelines, pack attribute schemas and their upgrade, and the
 * revision lock; the two-tier family rule, rank uniqueness and the rank lock of a referenced level,
 * retirement while a Job version still uses a family or level, the holders behind a level change,
 * and the typical next Jobs. Never exposed: a person, a head, a manager or a headcount; a
 * Brazil-only attribute as a column; a way to delete a unit, Job or Cost Centre (an imported family
 * or level nothing uses is removed only by reverting its Import Run).
 */
export { CAREER_TRACKS, EMPTY_REQUIREMENTS, REPORTING_MODES, REQUIREMENT_STRENGTHS } from './schema';
export type { CareerTrack, JobRequirements, PackAttributes, PackSchemaVersions, ReportingMode, RequirementLine, RequirementStrength } from './schema';
export {
  generateLadder, jobArchitecture, jobArchitectures, listJobFamilies, listJobLevels, occupationGroups, orgJobFamilyKind, orgJobLevelKind, saveJobFamily,
  saveJobLevel,
} from './job-architecture';
export type {
  ArchitectureFamily, ArchitectureLevel, JobArchitecture, JobFamilyInput, JobFamilyView, JobLevelInput, JobLevelView, LadderInput, OccupationGroup,
  TypicalNextJob,
} from './job-architecture';
export { UNIT_CHANGES, closeUnit, getUnit, orgUnitChanged, saveUnit, unitDescendants, unitDescendantsWhere, unitTree } from './units';
export type { TreeChange, UnitDetail, UnitHistoryRow, UnitInput, UnitNode, UnitTree, UnitValue, UpcomingChange, VersionKind } from './units';
export { deactivateJob, getJob, jobAttributeSchemas, listJobs, saveJob } from './jobs';
export type { JobDetail, JobHistoryRow, JobInput, JobValue, JobView, PackAttributeSchema } from './jobs';
export { listCostCentres, saveCostCentre } from './cost-centres';
export type { CostCentreInput, CostCentreView } from './cost-centres';
export { applyStructureOperations, cancelStructureOperations } from './operations';
export type { CancelStructureOperationsInput, ParentRef, StructureOperation, StructureOperationsInput, StructureOperationsResult } from './operations';
export { checkPlacement, resolveStructure } from './resolve';
export type { PlacementInput, ResolvedRecord, ResolvedStructure, Standing } from './resolve';
export { orgChoices } from './choices';
export type { OrgChoices } from './choices';
export { lockOrganisationDesign, orgSettings, saveOrgSettings, setPositionManagement } from './settings';
export type { OrgSettingsView } from './settings';
export { checkAllocation } from './domain/allocation';
export type { AllocationCheck, AllocationIssue, AllocationRow } from './domain/allocation';
export { NO_ATTRIBUTES, orgAttributesPort, registerOrgUsage } from './ports';
export type {
  AttributeCheck, AttributeField, AttributeIssue, AttributeSchema, JobAttributes, JobFacts, OrgAttributesPort, UsageAnswer, UsageFinding, UsageSubject,
} from './ports';
export { companyValue, jobEducationLevel, unitType } from './kinds';
export { companyValueReference } from './company-values';
export type { CompanyValueReference } from './company-values';
export { registerOrgStructure } from './registration';
export { JOB_ARCHITECTURE_SHEETS as orgStructureSheets } from './sheets';
export * as orgStructureInputs from './inputs';
