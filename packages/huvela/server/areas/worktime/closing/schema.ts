/**
 * Tables of operation group `closing` of the `worktime` area (ADR 0044), in the `huvela` schema,
 * prefixed `worktime_`.
 *
 * - `worktime_period_calendar`: per Legal Entity (optionally per Establishment), the rule that cuts
 *   Time Periods (the day a period starts, the payroll competence it feeds, the review deadline and
 *   the closing date after its end). A new row from a date is a new version of the place's calendar.
 * - `worktime_time_period`: one local-date range of a calendar, with its competence, its dates and
 *   the Pay Period it belongs to as an opaque reference without a foreign key (`worktime` is below
 *   `pay`).
 * - `worktime_time_sheet`: one relationship in one Time Period, one row per version. Stored states
 *   `open`, `reviewed`, `closed`, `superseded` (a closed version a reopening replaced) and
 *   `discarded` (a cancelled relationship); `ready` and `blocked` are computed from the gates and
 *   never stored. The worker's response is its own field. A closed version keeps what it froze (the
 *   result ids and quantities, the statement's Document version and Acceptance request, the Period
 *   Lock).
 * - `worktime_gate_waiver`: a gate HR waived for a sheet version, with a reason.
 * - `worktime_carried_difference`: a quantity-only change to a closed sheet carried to the next open
 *   sheet, with its origin. Immutable.
 */
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { StatementModel } from './domain/statement';

const column = (name: string) => sql.identifier(name);

export const COMPETENCE_RULES = ['end_month', 'start_month'] as const;
export type CompetenceRule = (typeof COMPETENCE_RULES)[number];

export const SHEET_STATES = ['open', 'reviewed', 'closed', 'superseded', 'discarded'] as const;
export type SheetState = (typeof SHEET_STATES)[number];

export const WORKER_RESPONSES = ['pending', 'acknowledged', 'contested', 'not_acknowledged'] as const;
export type WorkerResponse = (typeof WORKER_RESPONSES)[number];

/** The gates of closing a sheet, in the order a screen lists them. */
export const GATES = ['period_ended', 'blocking_findings', 'pending_treatment', 'open_contest', 'acquisition', 'manager_review'] as const;
export type Gate = (typeof GATES)[number];

/** The gates HR may waive with a reason; findings, treatment and Contests are resolved, never waived. */
export const WAIVABLE_GATES = ['manager_review', 'acquisition'] as const;
export type WaivableGate = (typeof WAIVABLE_GATES)[number];

/** Overtime of a closed day handed to payroll, with the dimensions the hand-off keeps. */
export interface FrozenOvertime {
  readonly day: string;
  readonly kind: string;
  readonly seconds: number;
  readonly night: boolean;
  readonly resultId: string | null;
}

/** What the hour bank posted at a closing (the `bank` group, through the closing bank port). */
export interface FrozenBank {
  readonly findings?: readonly { readonly kind: 'bank_shortfall' | 'reservation_uncovered'; readonly day: LocalDate; readonly seconds: number; readonly sourceRef?: string; readonly reservationId?: Id }[];
  /** Overtime the bank could not take, paid. */
  readonly toPay: readonly { readonly day: string; readonly kind: string; readonly seconds: number; readonly night: boolean }[];
  /** Bank quantities for payroll (`hour_bank_payout`, `hour_bank_settlement`, `hour_bank_discount`). */
  readonly quantities: readonly { readonly kind: string; readonly seconds: number; readonly premiumRate: string | null; readonly day: string }[];
  readonly balanceSeconds: number;
}

/** What a closed sheet version froze. */
export interface FrozenSheet {
  readonly dayResultIds: readonly Id[];
  readonly periodResultId: string | null;
  /** Seconds (or days, for `*_days` kinds) from the sheet's days and the weeks that end in it. */
  readonly periodQuantities: Readonly<Record<string, number>>;
  /** Beginning of the first weekly dependency if it precedes the sheet, otherwise the sheet start. */
  readonly weeklyFrom?: LocalDate;
  /** Overtime slices destined to pay, by day, kind and night share. */
  readonly overtime: readonly FrozenOvertime[];
  /** `null` while no hour bank posts at closing. */
  readonly bank: FrozenBank | null;
  readonly statement?: StatementModel;
}

export const worktimePeriodCalendar = tenantTable('worktime_period_calendar', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  /** The day of the month a period starts (1: calendar months; 26: the 26th to the 25th). */
  startDay: integer('start_day').notNull(),
  competenceRule: enumColumn('competence_rule', COMPETENCE_RULES).notNull(),
  /** Days after the period's last day: the review deadline, then the closing date. */
  reviewDays: integer('review_days').notNull(),
  closingDays: integer('closing_days').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  /** Whether the manager's review is a gate of closing. */
  managerReviewGate: boolean('manager_review_gate').notNull().default(true),
  recordedAt: instantColumn('recorded_at').notNull(),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
}, table => [
  index('worktime_period_calendar_place_idx').on(table.organizationId, table.legalEntityId, table.effectiveFrom),
]);

export const worktimeTimePeriod = tenantTable('worktime_time_period', {
  calendarId: idColumn('calendar_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  startsOn: localDateColumn('starts_on').notNull(),
  /** The last day of the period (inclusive). */
  endsOn: localDateColumn('ends_on').notNull(),
  /** The payroll competence it feeds, `YYYY-MM`. */
  competence: text('competence').notNull(),
  reviewDeadline: localDateColumn('review_deadline').notNull(),
  closingDate: localDateColumn('closing_date').notNull(),
  /** The Pay Period it belongs to, opaque; `null` until payroll's source answers. */
  payPeriodRef: text('pay_period_ref'),
  /** Set when every current sheet of the period is closed. */
  closedAt: instantColumn('closed_at'),
}, (table, { reference }) => [
  reference(table.calendarId, worktimePeriodCalendar),
  uniqueIndex('worktime_time_period_unique').on(table.organizationId, table.calendarId, table.startsOn),
  index('worktime_time_period_entity_idx').on(table.organizationId, table.legalEntityId, table.startsOn),
]);

export const worktimeTimeSheet = tenantTable('worktime_time_sheet', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The Establishment of the relationship's work setting on the sheet's first day, for progress by place. */
  establishmentId: idColumn('establishment_id'),
  periodId: idColumn('period_id').notNull(),
  /** The id of version 1: every version of one sheet shares it. */
  seriesId: idColumn('series_id').notNull(),
  sheetVersion: integer('sheet_version').notNull(),
  isCurrent: boolean('is_current').notNull().default(true),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on').notNull(),
  state: enumColumn('state', SHEET_STATES).notNull(),
  workerResponse: classified(enumColumn('worker_response', WORKER_RESPONSES).notNull(), 'time'),
  responseAt: instantColumn('response_at'),
  /** When the issued statement was made available to the worker. */
  availableAt: instantColumn('available_at'),
  reviewedBy: classified(text('reviewed_by'), 'directory'),
  reviewedAt: instantColumn('reviewed_at'),
  closedBy: classified(text('closed_by'), 'directory'),
  closedAt: instantColumn('closed_at'),
  lockId: idColumn('lock_id'),
  statementDocumentId: idColumn('statement_document_id'),
  statementVersionId: idColumn('statement_version_id'),
  acceptanceRequestId: idColumn('acceptance_request_id'),
  frozen: classified(jsonb('frozen').$type<FrozenSheet>(), 'time'),
  /** A termination's sheet, ending on the last day and closing ahead of the cycle; its hand-off is `final`. */
  final: boolean('final').notNull().default(false),
  reopenReason: text('reopen_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('worktime_time_sheet_version_unique').on(table.organizationId, table.seriesId, table.sheetVersion),
  uniqueIndex('worktime_time_sheet_current_unique').on(table.organizationId, table.relationshipId, table.periodId)
    .where(sql`${column('is_current')} and ${column('state')} <> 'discarded'`),
  index('worktime_time_sheet_period_idx').on(table.organizationId, table.periodId, table.state),
  index('worktime_time_sheet_relationship_idx').on(table.organizationId, table.relationshipId, table.startsOn),
]);

export const worktimeGateWaiver = tenantTable('worktime_gate_waiver', {
  sheetId: idColumn('sheet_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  gate: enumColumn('gate', WAIVABLE_GATES).notNull(),
  reason: classified(text('reason').notNull(), 'time'),
  waivedBy: classified(text('waived_by').notNull(), 'directory'),
  waivedAt: instantColumn('waived_at').notNull(),
}, (table, { reference }) => [
  reference(table.sheetId, worktimeTimeSheet),
  uniqueIndex('worktime_gate_waiver_unique').on(table.organizationId, table.sheetId, table.gate),
]);

export const worktimeCarriedDifference = tenantTable('worktime_carried_difference', {
  personId: idColumn('person_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The open sheet that carries it. */
  targetSheetId: idColumn('target_sheet_id').notNull(),
  /** The closed sheet version it comes from. */
  originSheetId: idColumn('origin_sheet_id').notNull(),
  originDay: localDateColumn('origin_day'),
  originCompetence: text('origin_competence').notNull(),
  impactId: idColumn('impact_id'),
  /** The stream or Timeline whose write raised the impact. */
  cause: text('cause').notNull(),
  /** The difference by quantity kind (positive or negative). */
  quantities: classified(jsonb('quantities').$type<Readonly<Record<string, number>>>().notNull(), 'time'),
  createdBy: classified(text('created_by').notNull(), 'directory'),
}, (table, { reference }) => [
  reference(table.targetSheetId, worktimeTimeSheet),
  reference(table.originSheetId, worktimeTimeSheet),
  index('worktime_carried_difference_target_idx').on(table.organizationId, table.targetSheetId),
]);
