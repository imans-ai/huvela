/**
 * Tables of operation group `rosters` of the `worktime` area, in the `huvela` schema (ADR 0013),
 * prefixed `worktime_`. Re-exported by the area's `schema.ts`.
 *
 * - `worktime_roster`: a Roster of one Establishment, one or more Crews and a date range, with its
 *   draft: the Planned Shifts a planner is preparing, one per relationship and date (class `time`).
 *   The draft is edited freely; only a publication is the write that counts. `current_version_id`
 *   names the Roster Version in force.
 * - `worktime_roster_version` (immutable): a publication, with who published it, the findings of
 *   the pack's check it was published with, the changes from the version before (each flagged
 *   `late` inside the notice window) and the reason given to override a hard block.
 * - `worktime_planned_shift` (immutable): the Planned Shifts of a version, `work`, `standby` or
 *   `rest`, each with the Shift Template version it came from or ad-hoc segments in its shape,
 *   kept whole so the Expected Day never depends on a later edit of a template.
 *
 * The Establishment, the Crews and the relationships are checked through their owners' reads; a
 * Planned Shift names its relationship's Person and Legal Entity, so the access kernel reads it with
 * plain SQL.
 */
import { sql } from 'drizzle-orm';
import { check, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { ShiftTemplateContent } from '../arrangements/domain/schedules';
import { worktimeShiftTemplateVersion } from '../arrangements/schema';
import { PLANNED_KINDS, type PlannedKind, type RosterFinding } from './domain/checks';

/** One shift of a draft, as the planner left it. */
export interface DraftShift {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly kind: PlannedKind;
  /** The Shift Template the planner painted (its current version is pinned at publication). */
  readonly templateId: Id | null;
  /** Ad-hoc segments in a template's shape, when no template is used. */
  readonly content: ShiftTemplateContent | null;
  readonly label: string | null;
}

/** How a relationship's date changed from the version before. */
export interface RosterChange {
  readonly relationshipId: Id;
  readonly date: LocalDate;
  readonly change: 'added' | 'changed' | 'removed';
  /** Inside the notice window (`worktime.roster_notice_days`): `late_roster_change`. */
  readonly late: boolean;
}

export const worktimeRoster = tenantTable('worktime_roster', {
  establishmentId: idColumn('establishment_id').notNull(),
  name: text('name').notNull(),
  crewIds: jsonb('crew_ids').$type<Id[]>().notNull(),
  dateFrom: localDateColumn('date_from').notNull(),
  dateTo: localDateColumn('date_to').notNull(),
  ...classified({ draft: jsonb('draft').$type<DraftShift[]>().notNull() }, 'time'),
  /** The Roster Version in force; null until the first publication. */
  currentVersionId: idColumn('current_version_id'),
  version: integer('version').notNull().default(1),
}, table => [
  check('worktime_roster_dates_check', sql`"date_to" >= "date_from"`),
  index('worktime_roster_establishment_idx').on(table.organizationId, table.establishmentId, table.dateFrom),
]);

export const worktimeRosterVersion = tenantTable('worktime_roster_version', {
  rosterId: idColumn('roster_id').notNull(),
  number: integer('number').notNull(),
  dateFrom: localDateColumn('date_from').notNull(),
  dateTo: localDateColumn('date_to').notNull(),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: text('published_by').notNull(),
  ...classified({
    findings: jsonb('findings').$type<RosterFinding[]>().notNull(),
    changes: jsonb('changes').$type<RosterChange[]>().notNull(),
    overrideReason: text('override_reason'),
  }, 'time'),
}, (table, { reference }) => [
  reference(table.rosterId, worktimeRoster),
  unique('worktime_roster_version_number_unique').on(table.organizationId, table.rosterId, table.number),
]);

export const worktimePlannedShift = tenantTable('worktime_planned_shift', {
  rosterVersionId: idColumn('roster_version_id').notNull(),
  rosterId: idColumn('roster_id').notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  date: localDateColumn('date').notNull(),
  templateVersionId: idColumn('template_version_id'),
  ...classified({
    kind: enumColumn('kind', PLANNED_KINDS).notNull(),
    content: jsonb('content').$type<ShiftTemplateContent>(),
    label: text('label'),
  }, 'time'),
}, (table, { reference }) => [
  reference(table.rosterVersionId, worktimeRosterVersion),
  reference(table.rosterId, worktimeRoster),
  reference(table.templateVersionId, worktimeShiftTemplateVersion),
  unique('worktime_planned_shift_unique').on(table.organizationId, table.rosterVersionId, table.relationshipId, table.date),
  index('worktime_planned_shift_relationship_idx').on(table.organizationId, table.relationshipId, table.date),
]);
