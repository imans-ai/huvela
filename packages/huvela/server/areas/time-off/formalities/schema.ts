/**
 * Tables of operation group `formalities` of the `time-off` area, in the `huvela` schema (ADR 0013),
 * prefixed `time_off_`. Re-exported by the area's `schema.ts`.
 *
 * `time_off_formality`: one step an Absence or a Collective Absence requires (ADR 0034), with its
 * due date and the explanation of how it was counted, who is responsible, its state, how it was
 * completed (authoritatively by the owning area, or recorded locally by HR with evidence) and, for
 * a filing, the fingerprint of what was reported. Overdue is computed when read.
 *
 * A step whose existence reveals a health fact (a benefit request, a return exam) keeps its code in
 * `code`, classified `health_occupational`; `open_code` repeats it only for the other steps, so a
 * reader without the class sees "a step due on <date>" and nothing else.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { COMPLETION_MODES, FORMALITY_STATES, FORMALITY_SUBJECT_KINDS } from './domain/formalities';
import { FORMALITY_KINDS, FORMALITY_RESPONSIBLES } from './domain/vocabulary';

/** How a due date was counted, shown beside it. */
export interface DueExplanation {
  /** `none`, or the anchor and offset of the pack's rule. */
  readonly rule: string;
  readonly anchorDate: string | null;
  /** The calendar days the computation read (holidays, Organization days), as the calendar kernel returned them. */
  readonly calendarVersions: readonly string[];
}

export const timeOffFormality = tenantTable('time_off_formality', {
  subjectKind: enumColumn('subject_kind', FORMALITY_SUBJECT_KINDS).notNull(),
  absenceId: idColumn('absence_id'),
  collectiveAbsenceId: idColumn('collective_absence_id'),
  /** The Person and relationship of an Absence; `null` for a Collective Absence. */
  personId: idColumn('person_id'),
  relationshipId: idColumn('relationship_id'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The pack's code of the step. */
  code: classified(text('code').notNull(), 'health_occupational'),
  /** The same code for a step that reveals nothing about health; `null` for a sensitive one. */
  openCode: text('open_code'),
  sensitive: boolean('sensitive').notNull(),
  kind: enumColumn('kind', FORMALITY_KINDS).notNull(),
  responsible: enumColumn('responsible', FORMALITY_RESPONSIBLES).notNull(),
  /** The pack that listed it, and its release. */
  pack: text('pack').notNull(),
  packRelease: text('pack_release').notNull(),
  dueOn: localDateColumn('due_on'),
  dueExplanation: jsonb('due_explanation').$type<DueExplanation>().notNull(),
  state: enumColumn('state', FORMALITY_STATES).notNull(),
  completion: enumColumn('completion', COMPLETION_MODES),
  /** A Document given as evidence of a local completion. */
  evidenceDocumentId: idColumn('evidence_document_id'),
  /** A reference given as evidence (a protocol, a receipt number of a filing made outside Huvela). */
  evidenceReference: text('evidence_reference'),
  note: text('note'),
  /** For a filing: the fingerprint of what was reported when it was completed, and the one before a rework. */
  fingerprint: text('fingerprint'),
  previousFingerprint: text('previous_fingerprint'),
  completedAt: instantColumn('completed_at'),
  completedBy: text('completed_by'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('time_off_formality_absence_code_unique').on(table.organizationId, table.absenceId, table.code),
  unique('time_off_formality_collective_code_unique').on(table.organizationId, table.collectiveAbsenceId, table.code),
  index('time_off_formality_due_idx').on(table.organizationId, table.legalEntityId, table.state, table.dueOn),
]);

export type FormalityRow = typeof timeOffFormality.$inferSelect;
