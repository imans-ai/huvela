/**
 * Tables of the `agenda` kernel module, in the `huvela` schema (ADR 0013, ADR 0033), prefixed
 * `agenda_`. Re-exported by `server/db/schema/index.ts`. Only this module reads or writes them.
 *
 * The agenda stores only what no source owns:
 *
 * - `agenda_organization_item`: an item the Organization enters at a Legal Entity, one-off or
 *   recurring by a calendar-kernel deadline rule, with an optional responsible of its own and the
 *   range it is active in. Removing it keeps the row.
 * - `agenda_responsibility`: one row per Legal Entity and family that has a Responsibility Matrix
 *   cell; `agenda_responsibility_version` is its Timeline: who answers for the family from a date.
 * - `agenda_mark`: done (with evidence or a note) or waived (with a reason) on an item of a
 *   non-authoritative source or of the Organization, by family and item key. Removing a mark keeps
 *   the row, so a mark inherited by an authoritative source stays as history.
 */
import { index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../db/schema/columns';
import { timelineTable } from '../timeline';
import type { Holder, OrganizationSchedule } from './domain/agenda';
import { ITEM_KINDS } from './ports';

/** What a mark says about an item. */
export const MARK_COMPLETIONS = ['done', 'waived'] as const;
export type MarkCompletion = (typeof MARK_COMPLETIONS)[number];

/** The evidence a mark carries: a Document, a link, or a note alone. */
export type MarkEvidence
  = | { readonly kind: 'document'; readonly documentId: string; readonly label: string }
    | { readonly kind: 'link'; readonly url: string; readonly label: string }
    | { readonly kind: 'note' };

export const ORGANIZATION_ITEM_STATES = ['active', 'removed'] as const;
export type OrganizationItemState = (typeof ORGANIZATION_ITEM_STATES)[number];

export const agendaOrganizationItem = tenantTable('agenda_organization_item', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  /** As the administrator wrote it. */
  title: text('title').notNull(),
  family: text('family').notNull(),
  kind: enumColumn('kind', ITEM_KINDS).notNull(),
  schedule: jsonb('schedule').$type<OrganizationSchedule>().notNull(),
  /** Who answers for this item; `null`: the family's cell of the Responsibility Matrix. */
  responsible: classified(jsonb('responsible').$type<Holder | null>(), 'directory'),
  activeFrom: localDateColumn('active_from').notNull(),
  /** Last day it is active (inclusive); `null`: open-ended. */
  activeTo: localDateColumn('active_to'),
  note: classified(text('note'), 'directory'),
  state: enumColumn('state', ORGANIZATION_ITEM_STATES).notNull(),
  createdBy: classified(text('created_by'), 'directory'),
  removedAt: instantColumn('removed_at'),
  removedBy: classified(text('removed_by'), 'directory'),
  version: integer('version').notNull().default(1),
}, table => [
  index('agenda_organization_item_entity_idx').on(table.organizationId, table.legalEntityId, table.state),
]);

export const agendaResponsibility = tenantTable('agenda_responsibility', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  family: text('family').notNull(),
  /** Raised by every new version, for `If-Match`. */
  version: integer('version').notNull().default(1),
}, table => [
  unique('agenda_responsibility_cell_unique').on(table.organizationId, table.legalEntityId, table.family),
]);

export const agendaResponsibilityVersion = timelineTable('agenda_responsibility_version', {
  holder: classified(jsonb('holder').$type<Holder>().notNull(), 'directory'),
}, (table, { reference }) => [reference(table.subjectId, agendaResponsibility)]);

export const agendaMark = tenantTable('agenda_mark', {
  family: text('family').notNull(),
  itemKey: text('item_key').notNull(),
  /** The source that answered the item when it was marked. */
  sourceCode: text('source_code').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  /** The item's due day when it was marked, for the history. */
  dueOn: localDateColumn('due_on').notNull(),
  completion: enumColumn('completion', MARK_COMPLETIONS).notNull(),
  evidence: jsonb('evidence').$type<MarkEvidence | null>(),
  /** The note given with done, or the reason given with waived. */
  note: classified(text('note'), 'directory'),
  markedBy: classified(text('marked_by').notNull(), 'directory'),
  markedAt: instantColumn('marked_at').notNull(),
  removedAt: instantColumn('removed_at'),
  removedBy: classified(text('removed_by'), 'directory'),
  removalReason: text('removal_reason'),
  version: integer('version').notNull().default(1),
}, table => [
  index('agenda_mark_item_idx').on(table.organizationId, table.family, table.itemKey),
  index('agenda_mark_entity_idx').on(table.organizationId, table.legalEntityId, table.dueOn),
]);
