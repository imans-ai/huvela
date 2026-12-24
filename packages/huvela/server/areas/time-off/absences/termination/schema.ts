/**
 * Tables of the termination part of operation group `absences` of the `time-off` area, in the
 * `huvela` schema, prefixed `time_off_`. Re-exported by the group's `schema.ts`.
 *
 * `time_off_termination_effect`: what the reaction to an applied termination did to one absence or
 * waiting request of the relationship (cancelled, truncated on the last day, withdrawn), with the
 * dates it had, so that when the termination is cancelled or the relationship reinstated HR is
 * offered to restore it through the normal checks; or what it could not do (`blocked`: the absence
 * reaches into a closed period) for HR to do by hand. One row per Movement and subject. The
 * absence, the request and the Movement are referenced by id with no foreign key.
 */
import { index, integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../../db/schema/columns';

export const TERMINATION_SUBJECTS = ['absence', 'request'] as const;
export type TerminationSubject = (typeof TERMINATION_SUBJECTS)[number];

export const TERMINATION_ACTIONS = ['cancelled', 'truncated', 'withdrawn'] as const;
export type TerminationAction = (typeof TERMINATION_ACTIONS)[number];

/**
 * `applied` by the reaction; `blocked` when it could not apply it; `restorable` once the termination
 * was cancelled or the relationship reinstated; `restored` or `dismissed` by HR from the worklist.
 */
export const TERMINATION_EFFECT_STATES = ['applied', 'blocked', 'restorable', 'restored', 'dismissed'] as const;
export type TerminationEffectState = (typeof TERMINATION_EFFECT_STATES)[number];

export const timeOffTerminationEffect = tenantTable('time_off_termination_effect', {
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  movementId: idColumn('movement_id').notNull(),
  subjectKind: enumColumn('subject_kind', TERMINATION_SUBJECTS).notNull(),
  subjectId: idColumn('subject_id').notNull(),
  action: enumColumn('action', TERMINATION_ACTIONS).notNull(),
  state: enumColumn('state', TERMINATION_EFFECT_STATES).notNull(),
  ...classified({
    lastDay: localDateColumn('last_day').notNull(),
    previousStartsOn: localDateColumn('previous_starts_on').notNull(),
    previousEndsOn: localDateColumn('previous_ends_on'),
  }, 'time'),
  /** The absence's type, to restore it; a health type reveals health. `null` for a request. */
  typeCode: classified(text('type_code'), 'health_occupational'),
  /** The absence HR recorded again when restoring a cancelled one. */
  restoredAbsenceId: idColumn('restored_absence_id'),
  decidedAt: instantColumn('decided_at'),
  ...classified({
    decidedBy: text('decided_by'),
    decisionReason: text('decision_reason'),
  }, 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_termination_effect_subject_unique').on(table.organizationId, table.movementId, table.subjectId),
  index('time_off_termination_effect_relationship_idx').on(table.organizationId, table.relationshipId, table.state),
  index('time_off_termination_effect_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export type TerminationEffectRow = typeof timeOffTerminationEffect.$inferSelect;
