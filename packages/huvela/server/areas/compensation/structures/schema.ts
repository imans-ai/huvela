/**
 * Tables of operation group `structures` of the `compensation` area, in the `huvela` schema (ADR
 * 0013), prefixed `compensation_`. Re-exported by the area's `schema.ts`. Only this group reads or
 * writes them; other modules ask the area's entry point.
 *
 * - `compensation_pay_grade`: a Pay Grade, Organization-wide (code, name, order, active dates).
 * - `compensation_grade_mapping`: the subject of one mapping, a Job alone (the Organization row)
 *   or a Job for one Legal Entity (which wins over the Organization row); what grade it maps to,
 *   and the job-evaluation evidence, is the Timeline `compensation_grade_mapping_version`.
 * - `compensation_pay_plan`: the record of a job-and-salary plan (evidence, never a shield).
 * - `compensation_pay_structure`: currency (immutable), pay basis, reference hours, the Reference
 *   Pay measure, Step enforcement, range audiences and the scope; its published content is the
 *   Timeline `compensation_pay_structure_version`, whose rows are never edited (a Correction
 *   supersedes one for the same interval).
 * - `compensation_pay_structure_draft`: a named scenario off the Timeline, with Expected Version.
 * - `compensation_placement_subject` and the Timeline `compensation_pay_placement`: the fact group
 *   `pay_placement`, the Step and an exceptional grade of a relationship, written only by Movements
 *   (or an Import Run).
 * - `compensation_off_cycle_change`: an Off-cycle Pay Change and its own route.
 *
 * Grades, plans and structures are Organization configuration, not personal data; the placement
 * and the off-cycle changes are about a person and carry their Data Classes.
 * Legal Entities, Establishments, Work Locations, Jobs and Documents belong to other modules, so
 * their references are checked through those modules' entry points, not by a foreign key.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { timelineTable } from '../../../kernel/timeline';

/** How a structure's amounts are expressed. */
export const PAY_BASES = ['monthly', 'hourly', 'annual'] as const;
export type PayBasis = (typeof PAY_BASES)[number];

/** What a person's pay is compared with the range as. */
export const REFERENCE_MEASURES = ['base_only', 'base_plus_fixed'] as const;
export type ReferenceMeasure = (typeof REFERENCE_MEASURES)[number];

/** `exact`: the pay equals the Step value; `envelope`: the pay lies within the range, the Step is the landing point. */
export const STEP_ENFORCEMENTS = ['exact', 'envelope'] as const;
export type StepEnforcement = (typeof STEP_ENFORCEMENTS)[number];

/** Who may see a structure's ranges, additive; `specialists` always (ADR 0061). */
export const RANGE_AUDIENCES = ['specialists', 'managers_for_reports', 'own_range', 'candidates', 'everyone'] as const;
export type RangeAudience = (typeof RANGE_AUDIENCES)[number];

/** How a Job was evaluated for its grade. Recorded evidence only; no point-factor tool. */
export const EVALUATION_METHODS = ['none', 'ranking', 'classification', 'point_factor', 'market_pricing'] as const;
export type EvaluationMethod = (typeof EVALUATION_METHODS)[number];

/** The instrument that adopted a Pay Plan. */
export const PLAN_INSTRUMENTS = ['internal_rule', 'collective_agreement'] as const;
export type PlanInstrument = (typeof PLAN_INSTRUMENTS)[number];

/** The promotion criteria a Pay Plan states. */
export const PROMOTION_CRITERIA = ['merit', 'seniority', 'both', 'either'] as const;
export type PromotionCriteria = (typeof PROMOTION_CRITERIA)[number];

/** The Relationship Kinds a structure may cover; contractors and external workers never get a range. */
export const SCOPE_KINDS = ['employee', 'intern', 'officer'] as const;
export type ScopeKind = (typeof SCOPE_KINDS)[number];

/** How a draft was closed. */
export const DRAFT_OUTCOMES = ['published', 'discarded'] as const;
export type DraftOutcome = (typeof DRAFT_OUTCOMES)[number];

/** A structure's scope: Legal Entities required, the rest optional (empty means "any"). */
export interface StructureScope {
  readonly legalEntityIds: readonly string[];
  readonly establishmentIds: readonly string[];
  readonly workLocationIds: readonly string[];
  readonly kinds: readonly ScopeKind[];
}

/** One Step of a range: amounts are decimal strings in the structure's currency and basis. */
export interface StepContent {
  readonly code: string;
  readonly value: string;
}

/** One Pay Range of a version: one per grade. */
export interface RangeContent {
  readonly gradeId: string;
  readonly min: string;
  readonly midpoint: string;
  readonly max: string;
  /** Ordered; the first equals the minimum and the last the maximum. Empty when the range has none. */
  readonly steps: readonly StepContent[];
}

/** The full content of a structure version or draft. */
export interface StructureContent {
  readonly ranges: readonly RangeContent[];
}

/** The impact of a structure version or draft on the people of one Legal Entity and Establishment. */
export interface SimulationGroup {
  readonly legalEntityId: string;
  readonly establishmentId: string | null;
  /** The relationships in force the structure would apply to. */
  readonly population: number;
  /** `null` while pay cannot be read (`payStatus` `unsupported`). */
  readonly belowMinimum: number | null;
  readonly aboveMaximum: number | null;
  /** People with no grade, no range for their grade, or (when pay is read) no measurable pay. */
  readonly missingInputs: number;
  /** What it costs to bring everyone below to the minimum, a decimal in the structure's currency; `null` while pay cannot be read. */
  readonly costToMinimumMonthly: string | null;
  readonly costToMinimumAnnual: string | null;
}

/** What the impact simulation found, stored with the draft and with the publication as its input snapshot. */
export interface SimulationSnapshot {
  readonly on: string;
  /** `unsupported` while no area answers `payFacts`: the population is counted, pay is not. */
  readonly payStatus: 'read' | 'unsupported';
  readonly currency: string;
  readonly population: number;
  readonly belowMinimum: number | null;
  readonly aboveMaximum: number | null;
  readonly missingInputs: number;
  readonly costToMinimumMonthly: string | null;
  readonly costToMinimumAnnual: string | null;
  /** Per Legal Entity and Establishment, in that order. */
  readonly groups: readonly SimulationGroup[];
}

export const compensationPayGrade = tenantTable('compensation_pay_grade', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  /** The order of grades, lowest first; unique per Organization. */
  sort: integer('sort').notNull(),
  activeFrom: localDateColumn('active_from').notNull(),
  /** First day the grade is no longer offered; null while it is. */
  activeUntil: localDateColumn('active_until'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('compensation_pay_grade_code_unique').on(table.organizationId, table.code),
  unique('compensation_pay_grade_sort_unique').on(table.organizationId, table.sort),
  check('compensation_pay_grade_dates_check', sql`"active_until" is null or "active_until" > "active_from"`),
]);

/** The subject of a Job Grade Mapping: a Job, for the whole Organization or for one Legal Entity. */
export const compensationJobGradeMapping = tenantTable('compensation_grade_mapping', {
  jobId: idColumn('job_id').notNull(),
  /** `null`: the Organization row; a Legal Entity row wins over it for that entity. */
  legalEntityId: idColumn('legal_entity_id'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('compensation_grade_mapping_unique').on(table.organizationId, table.jobId, table.legalEntityId).nullsNotDistinct(),
]);

/** The grade a Job maps to over time, with the evaluation evidence. */
export const compensationJobGradeMappingVersion = timelineTable('compensation_grade_mapping_version', {
  /** `null` ends a mapping from a date: the Job has no grade from then. */
  gradeId: idColumn('grade_id'),
  method: enumColumn('method', EVALUATION_METHODS).notNull().default('none'),
  /** Points or class, as the method states it. */
  result: text('result'),
  evaluatedOn: localDateColumn('evaluated_on'),
  note: text('note'),
  documentId: idColumn('document_id'),
}, (table, { reference }) => [
  reference(table.subjectId, compensationJobGradeMapping),
  reference(table.gradeId, compensationPayGrade),
]);

export const compensationPayPlan = tenantTable('compensation_pay_plan', {
  name: text('name').notNull(),
  instrument: enumColumn('instrument', PLAN_INSTRUMENTS).notNull(),
  /** The Collective Agreement clause (a `rules` record id) when the instrument is one. */
  agreementClauseId: idColumn('agreement_clause_id'),
  adoptedOn: localDateColumn('adopted_on').notNull(),
  promotionCriteria: enumColumn('promotion_criteria', PROMOTION_CRITERIA).notNull(),
  /** The regulation, a Document of the `documents` kernel. */
  documentId: idColumn('document_id'),
  visibleToEmployees: boolean('visible_to_employees').notNull().default(false),
  structureIds: jsonb('structure_ids').$type<readonly string[]>().notNull().default([]),
  note: text('note'),
  version: integer('version').notNull().default(1),
});

export const compensationPayStructure = tenantTable('compensation_pay_structure', {
  code: text('code').notNull(),
  name: text('name').notNull(),
  /** ISO 4217; never changes once the structure exists. */
  currency: text('currency').notNull(),
  basis: enumColumn('basis', PAY_BASES).notNull(),
  /** Full-time weekly hours the ranges assume, a decimal string. */
  referenceWeeklyHours: text('reference_weekly_hours').notNull(),
  /** Hours in a month for an hourly comparison, proposed by the pack and confirmed by the Organization. */
  monthlyDivisor: text('monthly_divisor'),
  /** Payments in a year for an annual comparison (12 by default; Portugal 14). */
  paymentsPerYear: integer('payments_per_year').notNull().default(12),
  referenceMeasure: enumColumn('reference_measure', REFERENCE_MEASURES).notNull().default('base_only'),
  stepEnforcement: enumColumn('step_enforcement', STEP_ENFORCEMENTS).notNull().default('envelope'),
  audiences: jsonb('audiences').$type<readonly RangeAudience[]>().notNull().default(['specialists']),
  scope: jsonb('scope').$type<StructureScope>().notNull(),
  /** First day the structure no longer applies; null while it does. */
  retiredOn: localDateColumn('retired_on'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('compensation_pay_structure_code_unique').on(table.organizationId, table.code),
  check('compensation_pay_structure_currency_check', sql`"currency" ~ '^[A-Z]{3}$'`),
  check('compensation_pay_structure_payments_check', sql`"payments_per_year" between 1 and 16`),
]);

/** The published content of a structure, on its Timeline. */
export const compensationPayStructureVersion = timelineTable('compensation_pay_structure_version', {
  content: jsonb('content').$type<StructureContent>().notNull(),
  /** The draft it was published from, if any. */
  draftId: idColumn('draft_id'),
  /** The impact simulation stored with the publication. */
  simulation: jsonb('simulation').$type<SimulationSnapshot>(),
}, (table, { reference }) => [
  reference(table.subjectId, compensationPayStructure),
]);

/** The states of an Off-cycle Pay Change: `approved` once its Movement was authorised and released. */
export const OFF_CYCLE_STATES = ['draft', 'pending', 'approved', 'rejected', 'withdrawn'] as const;
export type OffCycleState = (typeof OFF_CYCLE_STATES)[number];

/** A Pay Placement as a Movement carries it and as it is stored: empty means "derive from the Job". */
export interface GradeOverride {
  readonly gradeId: string;
  readonly reason: string;
}

/** What an Off-cycle Pay Change proposes: the absolute values of the Movement it becomes. */
export interface OffCycleProposal {
  /** The `base_pay` fact group's value, as the `pay` area takes it. */
  readonly basePay: Readonly<Record<string, unknown>>;
  /** The `pay_placement` value, or `null` to leave the placement as it is. */
  readonly payPlacement: { readonly stepCode: string | null; readonly gradeOverride: GradeOverride | null } | null;
}

/** The review kept with a submitted change: what the approvers saw (warnings, exported facts, pins). */
export interface OffCycleReview {
  readonly warnings: readonly { readonly code: string; readonly params: Readonly<Record<string, string>> }[];
  readonly facts: Readonly<Record<string, string | number | boolean | null>>;
  readonly pins: readonly { readonly kind: string; readonly ref: string }[];
}

/**
 * The subject rows of the Pay Placement Timeline: one per Employment Relationship that has one, with
 * the Person and Legal Entity the `people` area records, so audit events and access find them.
 */
export const compensationPlacementSubject = tenantTable('compensation_placement_subject', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
}, table => [
  unique('compensation_placement_subject_relationship_unique').on(table.organizationId, table.relationshipId),
  index('compensation_placement_subject_person_idx').on(table.organizationId, table.personId),
]);

/** The fact group `pay_placement`: the Step a person holds and an exceptional grade, over time. */
export const compensationPayPlacement = timelineTable('compensation_pay_placement', {
  ...classified({
    stepCode: text('step_code'),
    gradeOverrideId: idColumn('grade_override_id'),
    overrideReason: text('override_reason'),
  }, 'compensation'),
}, (table, { reference }) => [
  reference(table.gradeOverrideId, compensationPayGrade),
]);

/**
 * An Off-cycle Pay Change: a `pay_change` proposed by a compensation holder outside a review,
 * decided on its own route (`compensation.off_cycle_pay_change`) and applied as an Authorized
 * Movement. Until it is decided, the proposal is planning data (`compensation_planning`, ADR 0061).
 */
export const compensationOffCycleChange = tenantTable('compensation_off_cycle_change', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  effectiveDate: localDateColumn('effective_date').notNull(),
  reasonCode: text('reason_code'),
  ...classified({
    proposal: jsonb('proposal').$type<OffCycleProposal>().notNull(),
    justification: text('justification').notNull(),
    review: jsonb('review').$type<OffCycleReview>(),
  }, 'compensation_planning'),
  state: enumColumn('state', OFF_CYCLE_STATES).notNull().default('draft'),
  proposedBy: classified(text('proposed_by').notNull(), 'directory'),
  approvalCaseId: idColumn('approval_case_id'),
  movementId: idColumn('movement_id'),
  submittedAt: instantColumn('submitted_at'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('compensation_off_cycle_change_relationship_idx').on(table.organizationId, table.relationshipId),
  index('compensation_off_cycle_change_state_idx').on(table.organizationId, table.state),
]);

export const compensationPayStructureDraft = tenantTable('compensation_pay_structure_draft', {
  structureId: idColumn('structure_id').notNull(),
  name: text('name').notNull(),
  /** The day the draft would take effect when published. */
  validFrom: localDateColumn('valid_from').notNull(),
  content: jsonb('content').$type<StructureContent>().notNull(),
  /** How the draft was made, for its history: `{ kind: 'uplift', percent, … }` and the like. */
  origin: jsonb('origin').$type<Readonly<Record<string, unknown>>>(),
  simulation: jsonb('simulation').$type<SimulationSnapshot>(),
  /** Set when published or discarded; a closed draft is kept as history and never edited. */
  closedAt: instantColumn('closed_at'),
  closedAs: enumColumn('closed_as', DRAFT_OUTCOMES),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.structureId, compensationPayStructure),
  index('compensation_pay_structure_draft_structure_idx').on(table.organizationId, table.structureId),
]);
export const compensationSetting = tenantTable('compensation_setting', {
  settings: jsonb('settings').$type<{
    overBudget: 'warn' | 'require_exception_stage' | 'block'; minimum: number; managerEntities: readonly Id[];
    letter: { title: string; introduction: string; closing: string };
  }>().notNull(),
  version: integer('version').notNull(),
}, table => [unique('compensation_setting_organization_unique').on(table.organizationId)]);
