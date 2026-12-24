/**
 * Tables of operation group `reviews` of the `compensation` area (ADR 0061, ADR 0062), in the
 * `huvela` schema (ADR 0013), prefixed `compensation_`. Re-exported by the area's `schema.ts`. Only
 * this group reads or writes them; other modules ask the area's entry point.
 *
 * - `compensation_review`: a Compensation Review: name, period, effective and release dates, the
 *   Legal Entities of its scope, its components, its eligibility, Guideline Matrix and settings
 *   (frozen at launch: edited only while `draft`), its state and Expected Version.
 * - `compensation_review_budget_unit`: the planning hierarchy (a budget unit, its parent, the
 *   organisational unit it plans and its planner), drafted before launch and frozen then; a
 *   reassignment changes a planner with an audit event.
 * - `compensation_review_pool`: one Budget Pool per budget unit and currency, funded at launch.
 * - `compensation_review_participant`: the frozen population, one row per relationship, with its
 *   budget unit, currency, the baseline pay reading (`compensation`), proration, the current
 *   proposal (`compensation_planning`), its flags, and its landing state after approval.
 * - `compensation_review_revision`: every change of a proposal, immutable (author, role, values,
 *   justification, guidance), so the trail survives calibration.
 * - `compensation_review_sheet`: a Planner Sheet per budget unit, `open → submitted → returned |
 *   accepted`.
 * - `compensation_review_package` and `compensation_review_package_manifest`: a Decision Package
 *   per Legal Entity (and a second part for the rows of its deciders), with its Approval Case, and
 *   the immutable manifest of each submitted revision (the proposal revisions it decides).
 * - `compensation_review_item`: a reconciliation item, what changed in the population since launch.
 * - `compensation_review_letter`: the Compensation Letter of a changed row, generated at approval
 *   and stored as a Document when the row lands.
 * - `compensation_pay_review_request`: a Pay-review Request filed by a manager, no amount.
 *
 * Legal Entities, units, Jobs, relationships, Movements, cases and Documents belong to other
 * modules, so they are opaque ids checked by the commands.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import { FUNDING_METHODS, type FundingMethod, type OverBudgetMode } from './domain/budget';
import type { EligibilityRules } from './domain/eligibility';
import { type Component, type ComponentPercents, type GuidelineMatrix, type RowFlag, SIGNAL_SOURCES } from './domain/guidance';
import { RECONCILIATION_KINDS } from './domain/reconcile';

/** `draft → planning → calibration → in_approval → approved → closed`, `cancelled` before any row landed. */
export const REVIEW_STATES = ['draft', 'planning', 'calibration', 'in_approval', 'approved', 'closed', 'cancelled'] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

export const SHEET_STATES = ['open', 'submitted', 'returned', 'accepted'] as const;
export type SheetState = (typeof SHEET_STATES)[number];

/** A row's landing state after approval; `pending` before. */
export const LANDING_STATES = ['pending', 'ready', 'landed', 'stale', 'awaiting_acceptance', 'excluded', 'failed', 'unchanged'] as const;
export type LandingState = (typeof LANDING_STATES)[number];

export const PARTICIPANT_STATES = ['included', 'excluded'] as const;
export type ParticipantState = (typeof PARTICIPANT_STATES)[number];

export const REVISION_ROLES = ['planner', 'planner_above', 'calibrator'] as const;
export type RevisionRole = (typeof REVISION_ROLES)[number];

export const PACKAGE_STATES = ['pending', 'approved', 'rejected', 'returned', 'withdrawn'] as const;
export type PackageState = (typeof PACKAGE_STATES)[number];

export const ITEM_STATES = ['open', 'resolved'] as const;
export type ItemState = (typeof ITEM_STATES)[number];

export const ITEM_RESOLUTIONS = ['keep', 'include', 'exclude'] as const;
export type ItemResolution = (typeof ITEM_RESOLUTIONS)[number];

export const REQUEST_STATES = ['requested', 'converted', 'declined'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** The settings of a review: what happens over budget, whether a neutral message goes to rows without a change. */
export interface ReviewSettings {
  readonly overBudget: OverBudgetMode;
  readonly noChangeMessage: boolean;
  readonly awardRunIds?: readonly Id[];
}

/** How each pool of a review is funded at launch (one method for the whole review). */
export interface ReviewFunding {
  readonly method: FundingMethod;
  /** For `percent_of_eligible_pay`: the percent, a decimal string. */
  readonly percent: string | null;
  /** For `amount`: the amount per budget unit and currency, decimal strings. */
  readonly amounts: readonly { readonly budgetUnitId: Id; readonly currency: string; readonly amount: string }[];
}

/** The pay reading frozen at launch, in the `pay` area's terms and the range's. */
export interface Baseline {
  readonly amount: string | null;
  readonly currency: string | null;
  readonly payUnit: string | null;
  readonly referencePay: string | null;
  readonly rangePosition: string | null;
  readonly gradeCode: string | null;
  readonly jobId: Id | null;
  readonly unitId: Id | null;
  /** Why no pay could be read (`pay_unsupported`, `pay_missing`, …). */
  readonly unavailable: string | null;
}

/** The guidance stored with a proposal: the matrix row and column, the cell, and the review of the pay against the range. */
export interface ProposalGuidance {
  readonly row: string;
  readonly column: number | null;
  readonly cell: { readonly min: string; readonly target: string; readonly max: string } | null;
  readonly proratedTarget: string | null;
  readonly rangeWarnings: readonly string[];
  readonly signal: { readonly band: string | null; readonly source: string; readonly contested: boolean } | null;
}

/** The Movement an approved row becomes, as the people area's `AuthorizedPayload` takes it, with the pay it replaces. */
export interface AuthorizedRowPayload {
  readonly relationshipId: Id;
  readonly type: 'pay_change' | 'job_change';
  readonly effectiveDate: LocalDate;
  readonly reasonCode: string;
  readonly changes: Readonly<Record<string, unknown>>;
  readonly currentAmount: string;
  readonly payUnit: string;
}

export const compensationReview = tenantTable('compensation_review', {
  name: text('name').notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  effectiveDate: localDateColumn('effective_date').notNull(),
  releaseDate: localDateColumn('release_date').notNull(),
  legalEntityIds: jsonb('legal_entity_ids').$type<readonly Id[]>().notNull(),
  components: jsonb('components').$type<readonly Component[]>().notNull(),
  eligibility: jsonb('eligibility').$type<EligibilityRules>().notNull(),
  matrix: jsonb('matrix').$type<GuidelineMatrix>().notNull(),
  signalSource: enumColumn('signal_source', SIGNAL_SOURCES).notNull().default('none'),
  funding: jsonb('funding').$type<ReviewFunding>().notNull(),
  settings: jsonb('settings').$type<ReviewSettings>().notNull(),
  state: enumColumn('state', REVIEW_STATES).notNull().default('draft'),
  launchedBy: classified(text('launched_by'), 'directory'),
  launchedAt: instantColumn('launched_at'),
  closedAt: instantColumn('closed_at'),
  /** Why it was cancelled or closed, when it was. */
  closeReason: text('close_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  index('compensation_review_state_idx').on(table.organizationId, table.state),
  check('compensation_review_period_check', sql`"period_from" <= "period_to"`),
]);

export const compensationReviewBudgetUnit = tenantTable('compensation_review_budget_unit', {
  reviewId: idColumn('review_id').notNull(),
  parentId: idColumn('parent_id'),
  name: text('name').notNull(),
  unitId: idColumn('unit_id'),
  plannerPersonId: idColumn('planner_person_id').notNull(),
  sort: integer('sort').notNull().default(0),
  /** The area Grants issued to the planner for this unit's rows, one per Legal Entity (ADR 0061). */
  grantIds: jsonb('grant_ids').$type<readonly Id[]>().notNull().default([]),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  index('compensation_review_budget_unit_review_idx').on(table.organizationId, table.reviewId),
  index('compensation_review_budget_unit_planner_idx').on(table.organizationId, table.plannerPersonId),
]);

export const compensationReviewPool = tenantTable('compensation_review_pool', {
  reviewId: idColumn('review_id').notNull(),
  budgetUnitId: idColumn('budget_unit_id').notNull(),
  currency: text('currency').notNull(),
  method: enumColumn('method', FUNDING_METHODS).notNull(),
  ...classified({
    authorised: text('authorised').notNull(),
    holdback: text('holdback').notNull().default('0.00'),
    /** What the authorised amount was funded from: the eligible pay annualised, or the amount given. */
    fundedFrom: text('funded_from').notNull(),
  }, 'compensation_planning'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  reference(table.budgetUnitId, compensationReviewBudgetUnit),
  unique('compensation_review_pool_unit_currency_unique').on(table.organizationId, table.budgetUnitId, table.currency),
]);

export const compensationReviewParticipant = tenantTable('compensation_review_participant', {
  reviewId: idColumn('review_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  budgetUnitId: idColumn('budget_unit_id').notNull(),
  /** Moved away from its own planner: the row is the planner's own. */
  routedUpward: boolean('routed_upward').notNull().default(false),
  /** At the root and the planner's own: only compensation plans it, in calibration. */
  plannedByCompensation: boolean('planned_by_compensation').notNull().default(false),
  currency: text('currency'),
  baseline: classified(jsonb('baseline').$type<Baseline>().notNull(), 'compensation'),
  proration: text('proration').notNull(),
  state: enumColumn('state', PARTICIPANT_STATES).notNull().default('included'),
  exclusionReason: text('exclusion_reason'),
  ...classified({
    /** The current proposal (the last revision): components as percents, the absolute new pay, a new Job. */
    components: jsonb('components').$type<ComponentPercents>(),
    newAmount: text('new_amount'),
    newJobId: idColumn('new_job_id'),
    planningBand: text('planning_band'),
    justification: text('justification'),
    guidance: jsonb('guidance').$type<ProposalGuidance>(),
    flags: jsonb('flags').$type<readonly RowFlag[]>(),
    /** (new − current) annualised, the pool's consumption. */
    consumption: text('consumption'),
    protectedLeave: boolean('protected_leave'),
    reviewRequested: boolean('review_requested').notNull().default(false),
    /** At approval: the exact Movement the package authorises (ADR 0175), which the authority's verifier hashes. */
    authorizedPayload: jsonb('authorized_payload').$type<AuthorizedRowPayload>(),
  }, 'compensation_planning'),
  revision: integer('revision').notNull().default(0),
  landing: enumColumn('landing', LANDING_STATES).notNull().default('pending'),
  landingNote: text('landing_note'),
  packageId: idColumn('package_id'),
  movementId: idColumn('movement_id'),
  /** The authority reference the Movement was authorised under (a new one after a stale row is kept). */
  authorityRef: text('authority_ref'),
  communicatorPersonId: idColumn('communicator_person_id'),
  communicatedAt: instantColumn('communicated_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  reference(table.budgetUnitId, compensationReviewBudgetUnit),
  unique('compensation_review_participant_relationship_unique').on(table.organizationId, table.reviewId, table.relationshipId),
  index('compensation_review_participant_unit_idx').on(table.organizationId, table.budgetUnitId),
  index('compensation_review_participant_relationship_idx').on(table.organizationId, table.relationshipId),
]);

export const compensationReviewRevision = tenantTable('compensation_review_revision', {
  reviewId: idColumn('review_id').notNull(),
  participantId: idColumn('participant_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  number: integer('number').notNull(),
  role: enumColumn('role', REVISION_ROLES).notNull(),
  author: classified(text('author').notNull(), 'directory'),
  ...classified({
    components: jsonb('components').$type<ComponentPercents>().notNull(),
    newAmount: text('new_amount').notNull(),
    newJobId: idColumn('new_job_id'),
    planningBand: text('planning_band'),
    justification: text('justification'),
    guidance: jsonb('guidance').$type<ProposalGuidance>().notNull(),
    flags: jsonb('flags').$type<readonly RowFlag[]>().notNull(),
    consumption: text('consumption'),
  }, 'compensation_planning'),
}, (table, { reference }) => [
  reference(table.participantId, compensationReviewParticipant),
  unique('compensation_review_revision_number_unique').on(table.organizationId, table.participantId, table.number),
  index('compensation_review_revision_person_idx').on(table.organizationId, table.personId),
]);

export const compensationReviewSheet = tenantTable('compensation_review_sheet', {
  reviewId: idColumn('review_id').notNull(),
  budgetUnitId: idColumn('budget_unit_id').notNull(),
  state: enumColumn('state', SHEET_STATES).notNull().default('open'),
  submittedAt: instantColumn('submitted_at'),
  returnNote: text('return_note'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  reference(table.budgetUnitId, compensationReviewBudgetUnit),
  unique('compensation_review_sheet_unit_unique').on(table.organizationId, table.budgetUnitId),
]);

export const compensationReviewPackage = tenantTable('compensation_review_package', {
  reviewId: idColumn('review_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** 1: the ordinary package of the Legal Entity; 2: the rows of the people who would decide it. */
  part: integer('part').notNull(),
  revision: integer('revision').notNull().default(1),
  state: enumColumn('state', PACKAGE_STATES).notNull().default('pending'),
  approvalCaseId: idColumn('approval_case_id'),
  facts: jsonb('facts').$type<Readonly<Record<string, string | number | boolean>>>().notNull(),
  submittedBy: classified(text('submitted_by').notNull(), 'directory'),
  submittedAt: instantColumn('submitted_at').notNull(),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  unique('compensation_review_package_part_unique').on(table.organizationId, table.reviewId, table.legalEntityId, table.part),
  check('compensation_review_package_part_check', sql`"part" >= 1`),
]);

/** One row of a package's manifest: the participant and the proposal revision it decides. */
export interface ManifestRow {
  readonly participantId: Id;
  readonly revisionId: Id;
  readonly revision: number;
}

export const compensationReviewPackageManifest = tenantTable('compensation_review_package_manifest', {
  packageId: idColumn('package_id').notNull(),
  revision: integer('revision').notNull(),
  rows: jsonb('rows').$type<readonly ManifestRow[]>().notNull(),
}, (table, { reference }) => [
  reference(table.packageId, compensationReviewPackage),
  unique('compensation_review_package_manifest_revision_unique').on(table.organizationId, table.packageId, table.revision),
]);

export const compensationReviewReconciliationItem = tenantTable('compensation_review_item', {
  reviewId: idColumn('review_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  kind: enumColumn('kind', RECONCILIATION_KINDS).notNull(),
  key: text('key').notNull(),
  movementId: idColumn('movement_id'),
  state: enumColumn('state', ITEM_STATES).notNull().default('open'),
  resolution: enumColumn('resolution', ITEM_RESOLUTIONS),
  note: classified(text('note'), 'compensation_planning'),
  resolvedBy: classified(text('resolved_by'), 'directory'),
  resolvedAt: instantColumn('resolved_at'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.reviewId, compensationReview),
  unique('compensation_review_item_key_unique').on(table.organizationId, table.reviewId, table.key),
]);

export const compensationReviewLetter = tenantTable('compensation_review_letter', {
  reviewId: idColumn('review_id').notNull(),
  participantId: idColumn('participant_id').notNull(),
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  locale: text('locale').notNull(),
  html: classified(text('html').notNull(), 'compensation'),
  documentId: idColumn('document_id'),
  deliveredAt: instantColumn('delivered_at'),
}, (table, { reference }) => [
  reference(table.participantId, compensationReviewParticipant),
  unique('compensation_review_letter_participant_unique').on(table.organizationId, table.participantId),
]);

export const compensationPayReviewRequest = tenantTable('compensation_pay_review_request', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  requestedBy: classified(text('requested_by').notNull(), 'directory'),
  reasonCode: text('reason_code').notNull(),
  ...classified({
    justification: text('justification').notNull(),
    decisionNote: text('decision_note'),
  }, 'compensation_planning'),
  desiredDate: localDateColumn('desired_date'),
  state: enumColumn('state', REQUEST_STATES).notNull().default('requested'),
  offCycleChangeId: idColumn('off_cycle_change_id'),
  decidedBy: classified(text('decided_by'), 'directory'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('compensation_pay_review_request_state_idx').on(table.organizationId, table.state),
  index('compensation_pay_review_request_relationship_idx').on(table.organizationId, table.relationshipId),
]);
