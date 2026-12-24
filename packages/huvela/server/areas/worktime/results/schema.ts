/**
 * Tables of operation group `results` of the `worktime` area, in the `huvela` schema (ADR 0013),
 * prefixed `worktime_`. Re-exported by the area's `schema.ts`.
 *
 * - `worktime_day_result`: one current row per relationship and Operational Day (`is_current`),
 *   replaced on recompute when its `inputs_hash` changes; a row a closing pinned (the `closing`
 *   group sets `sheet_id`) is never rewritten. Content (marks, slices, quantities, findings) and the
 *   manifest of pins are class `time`. `blocking` and `attention` count the findings that block
 *   closing and every finding someone should look at (all but `info`), so worklists are plain
 *   indexed queries.
 * - `worktime_period_result`: the weekly (and, with closing, the Time Sheet's) quantities and
 *   findings, by the same rules.
 * - `worktime_dirty_mark`: a durable "recompute this relationship over this range", written in the
 *   transaction of whatever changed an input and drained by the `worktime.recompute` due work.
 * - `worktime_finding_ack`: a person's acknowledgement of a finding, keyed by the finding and the
 *   cause fingerprint it saw, with the Day Result revision it was given on. It holds while a
 *   current finding has that key and fingerprint, across recomputations; when the day's marks
 *   change the fingerprint changes and the row is voided (`voided_at`). "No absence" for a day
 *   without marks is one. Findings themselves are derived content of the results, never rows with a
 *   lifecycle.
 *
 * - `worktime_overtime_authorisation`: an Overtime Authorisation asked before
 *   the fact for a relationship, a date range and a maximum a day, decided by the line manager
 *   through an Approval Case. It is planning information: it never holds back worked time.
 *
 * Every row names the relationship, its Person and its Legal Entity, so the access kernel reads it
 * with plain SQL. The relationship is another area's record and carries no foreign key here.
 */
import { sql } from 'drizzle-orm';
import { boolean, check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { COMPLETENESS, type CoreFinding, type DayContent, type Finding, type Manifest, RESULT_STATES, type Severity } from './domain/types';

export const worktimeResultSetting = tenantTable('worktime_result_setting', {
  graceHours: integer('grace_hours').notNull(),
  severities: jsonb('severities').$type<Partial<Record<CoreFinding, Severity>>>().notNull(),
  version: integer('version').notNull(),
}, table => [unique('worktime_result_setting_organization_unique').on(table.organizationId)]);

/** An Overtime Authorisation's states: asked, then approved or rejected by the line manager, or withdrawn by the requester. */
export const AUTHORISATION_STATES = ['requested', 'approved', 'rejected', 'withdrawn'] as const;
export type AuthorisationState = (typeof AUTHORISATION_STATES)[number];

export const PERIOD_KINDS = ['week', 'sheet'] as const;
export type PeriodKind = (typeof PERIOD_KINDS)[number];

const subject = () => ({
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
});

export const worktimeDayResult = tenantTable('worktime_day_result', {
  ...subject(),
  operationalDay: localDateColumn('operational_day').notNull(),
  /** The Time Sheet that froze this revision (the `closing` group); null while the day is open. */
  sheetId: idColumn('sheet_id'),
  revision: integer('revision').notNull(),
  isCurrent: boolean('is_current').notNull().default(true),
  ...classified({
    content: jsonb('content').$type<DayContent>().notNull(),
    manifest: jsonb('manifest').$type<Manifest>().notNull(),
  }, 'time'),
  inputsHash: text('inputs_hash').notNull(),
  completeness: enumColumn('completeness', COMPLETENESS).notNull(),
  state: enumColumn('state', RESULT_STATES).notNull(),
  blocking: integer('blocking').notNull().default(0),
  attention: integer('attention').notNull().default(0),
  computedAt: instantColumn('computed_at').notNull(),
}, table => [
  unique('worktime_day_result_revision_unique').on(table.organizationId, table.relationshipId, table.operationalDay, table.revision),
  index('worktime_day_result_relationship_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
  index('worktime_day_result_entity_idx').on(table.organizationId, table.legalEntityId, table.operationalDay),
]);

export const worktimePeriodResult = tenantTable('worktime_period_result', {
  ...subject(),
  kind: enumColumn('kind', PERIOD_KINDS).notNull(),
  periodFrom: localDateColumn('period_from').notNull(),
  periodTo: localDateColumn('period_to').notNull(),
  sheetId: idColumn('sheet_id'),
  revision: integer('revision').notNull(),
  isCurrent: boolean('is_current').notNull().default(true),
  ...classified({
    quantities: jsonb('quantities').$type<Readonly<Record<string, number>>>().notNull(),
    findings: jsonb('findings').$type<readonly Finding[]>().notNull(),
    manifest: jsonb('manifest').$type<Manifest>().notNull(),
  }, 'time'),
  inputsHash: text('inputs_hash').notNull(),
  blocking: integer('blocking').notNull().default(0),
  attention: integer('attention').notNull().default(0),
  computedAt: instantColumn('computed_at').notNull(),
}, table => [
  unique('worktime_period_result_revision_unique').on(table.organizationId, table.relationshipId, table.kind, table.periodFrom, table.revision),
  index('worktime_period_result_relationship_idx').on(table.organizationId, table.relationshipId, table.periodFrom),
]);

export const worktimeDirtyMark = tenantTable('worktime_dirty_mark', {
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  dateFrom: localDateColumn('date_from').notNull(),
  dateTo: localDateColumn('date_to').notNull(),
  causes: jsonb('causes').$type<readonly string[]>().notNull(),
  markedAt: instantColumn('marked_at').notNull(),
}, table => [
  index('worktime_dirty_mark_entity_idx').on(table.organizationId, table.legalEntityId, table.markedAt),
  index('worktime_dirty_mark_relationship_idx').on(table.organizationId, table.relationshipId, table.dateFrom),
]);

export const worktimeFindingAck = tenantTable('worktime_finding_ack', {
  ...subject(),
  kind: text('kind').notNull(),
  operationalDay: localDateColumn('operational_day').notNull(),
  anchor: text('anchor').notNull(),
  fingerprint: text('fingerprint').notNull(),
  /** The Day Result revision the finding was acknowledged on; `null` for a day computed for the read. */
  resultRevision: integer('result_revision'),
  ...classified({
    note: text('note'),
  }, 'time'),
  ...classified({
    acknowledgedBy: text('acknowledged_by').notNull(),
  }, 'directory'),
  acknowledgedAt: instantColumn('acknowledged_at').notNull(),
  /** Set when a recomputation no longer finds the finding with this fingerprint (its marks changed). */
  voidedAt: instantColumn('voided_at'),
}, table => [
  unique('worktime_finding_ack_key_unique').on(table.organizationId, table.relationshipId, table.kind, table.operationalDay, table.anchor, table.fingerprint),
  index('worktime_finding_ack_day_idx').on(table.organizationId, table.relationshipId, table.operationalDay),
]);

export const worktimeOvertimeAuthorisation = tenantTable('worktime_overtime_authorisation', {
  ...subject(),
  dateFrom: localDateColumn('date_from').notNull(),
  /** The last date covered (inclusive). */
  dateTo: localDateColumn('date_to').notNull(),
  state: enumColumn('state', AUTHORISATION_STATES).notNull(),
  ...classified({
    /** The most overtime a day the authorisation covers, in seconds. */
    maxSeconds: integer('max_seconds').notNull(),
    reason: text('reason').notNull(),
  }, 'time'),
  ...classified({
    requestedBy: text('requested_by').notNull(),
  }, 'directory'),
  approvalCaseId: idColumn('approval_case_id'),
  decidedAt: instantColumn('decided_at'),
  version: integer('version').notNull().default(1),
}, table => [
  check('worktime_overtime_authorisation_dates_check', sql`"date_to" >= "date_from"`),
  check('worktime_overtime_authorisation_max_check', sql`"max_seconds" > 0`),
  index('worktime_overtime_authorisation_relationship_idx').on(table.organizationId, table.relationshipId, table.dateFrom),
]);

export const worktimeImportedPeriodResult = tenantTable('worktime_imported_period_result', {
  ...subject(),
  month: localDateColumn('month').notNull(),
  quantities: classified(jsonb('quantities').$type<Readonly<Record<string, number>>>().notNull(), 'time'),
  importRunId: idColumn('import_run_id').notNull(),
  version: integer('version').notNull().default(1),
}, table => [
  unique('worktime_imported_period_result_month_unique').on(table.organizationId, table.relationshipId, table.month),
  index('worktime_imported_period_result_entity_idx').on(table.organizationId, table.legalEntityId, table.month),
  check('worktime_imported_period_result_month_check', sql`extract(day from "month") = 1`),
]);
