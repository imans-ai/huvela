/**
 * Tables of operation group `deliveries` of the `insights` area, in the `huvela` schema (ADR 0013),
 * prefixed `insights_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { FigureScope } from '../../../kernel/analytics';

export const CADENCES = ['week', 'month'] as const;
export const SCHEDULE_KINDS = ['delivery', 'alert'] as const;
export const SCHEDULE_STATES = ['active', 'paused'] as const;
export type Comparison = 'above' | 'below' | 'change';
export type AlertTarget
  = | { comparison: Comparison; threshold: number; coordinates?: Readonly<Record<string, string>>; openTask?: boolean }
    | { figure: { code: string; scope: FigureScope }; openTask?: boolean };
export interface ScheduleRecipient {
  signature: string | null;
  condition?: 'ok' | 'firing' | 'unavailable';
  handling?: 'unacknowledged' | 'acknowledged' | 'snoozed';
  lastKnown?: 'ok' | 'firing';
  snoozedThrough?: LocalDate;
  resultId?: Id;
}

export const insightsSchedule = tenantTable('insights_schedule', {
  kind: enumColumn('kind', SCHEDULE_KINDS).notNull(),
  owner: classified(text('owner').notNull(), 'directory'),
  recipientUserIds: classified(jsonb('recipient_user_ids').$type<readonly string[]>().notNull(), 'directory'),
  recipients: classified(jsonb('recipients').$type<Record<string, ScheduleRecipient>>().notNull(), 'directory'),
  ownerSignature: text('owner_signature'),
  viewId: idColumn('view_id'),
  viewShape: text('view_shape'),
  definitions: jsonb('definitions').$type<Readonly<Record<string, number>>>().notNull(),
  alert: jsonb('alert').$type<AlertTarget>(),
  cadence: enumColumn('cadence', CADENCES).notNull(),
  state: enumColumn('state', SCHEDULE_STATES).notNull(),
  pauseReason: text('pause_reason'),
  pausedAt: instantColumn('paused_at'),
  periodEnd: localDateColumn('period_end').notNull(),
  lastRun: localDateColumn('last_run'),
  version: integer('version').notNull(),
});
