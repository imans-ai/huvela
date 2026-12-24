/**
 * Tables of operation group `engine` of the `journeys` area, in the `huvela` schema (ADR 0013),
 * prefixed `journeys_`. Re-exported by the area's `schema.ts`.
 *
 * - `journeys_template`: a Journey Template of one kind, its place in the Organization's order,
 *   whether it is the shipped catch-all (always tried last), its retirement, and the draft HR is
 *   editing (selection, definition, auto open) until it is published.
 * - `journeys_template_version` (immutable): a published version: its number, selection and
 *   definition, frozen. A new version is a new row; no running Journey migrates.
 * - `journeys_journey`: one run for an Employment Relationship, keyed by its trigger (unique), with
 *   the template version and pack release it was resolved from, the resolved snapshot with its
 *   explanations, the Reference Dates and their originals, the state and the `tasks` Checklist.
 * - `journeys_journey_item`: one Journey Item, the Task it is (with the Task's title, owners, state
 *   and due days as this group last saw them), its class, origin, the Journey Action's reference,
 *   its Waiver, and what a cancellation answered for it.
 * - `journeys_journey_role`: who holds a Journey Role, bound by whom and when, until when.
 *
 * Every journey row carries the subject's Person, relationship and Legal Entity, written at the
 * command from the people port, so the access module decides reads in plain SQL. Items and roles
 * are read through their Journey's anchors. The relationship, Person and Legal Entity are other
 * modules' rows: checked through their entry points, without a foreign key. The `tasks` Checklist
 * and its Tasks are referenced by id only.
 */
import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { Owner } from '../../../kernel/tasks';
import type { LocalDate } from '../../../kernel/time';
import {
  APPLICABILITIES, ITEM_CLASSES, ITEM_ORIGINS, ITEM_TASK_STATES, JOURNEY_KINDS, JOURNEY_STATES, REVERSAL_OUTCOMES, type TemplateDefinition, TRIGGER_KINDS,
  WAIVER_CLASSES,
} from './domain/model';
import type { JourneySnapshot } from './snapshot';

export const journeysTemplate = tenantTable('journeys_template', {
  kind: enumColumn('kind', JOURNEY_KINDS).notNull(),
  name: text('name').notNull(),
  /** Its place in the Organization's order of the kind (from 1); the catch-all is tried last whatever its place. */
  position: integer('position').notNull(),
  /** The shipped template of the kind with an empty selection. */
  catchAll: boolean('catch_all').notNull().default(false),
  /** The reference default it was installed from, if any. */
  defaultKey: text('default_key'),
  /** The draft being edited: `null` when there is none. */
  draftSelection: jsonb('draft_selection').$type<readonly RelationshipPredicate[]>(),
  draftDefinition: jsonb('draft_definition').$type<TemplateDefinition>(),
  draftAutoOpen: boolean('draft_auto_open'),
  draftSavedAt: instantColumn('draft_saved_at'),
  retiredAt: instantColumn('retired_at'),
  version: integer('version').notNull().default(1),
}, table => [
  index('journeys_template_kind_idx').on(table.organizationId, table.kind, table.position),
  unique('journeys_template_default_key_unique').on(table.organizationId, table.defaultKey),
]);

export const journeysTemplateVersion = tenantTable('journeys_template_version', {
  templateId: idColumn('template_id').notNull(),
  number: integer('number').notNull(),
  selection: jsonb('selection').$type<readonly RelationshipPredicate[]>().notNull(),
  definition: jsonb('definition').$type<TemplateDefinition>().notNull(),
  /** A `proposed` Journey of this version is released at once (a move template's `auto_open`). */
  autoOpen: boolean('auto_open').notNull().default(false),
  publishedAt: instantColumn('published_at').notNull(),
  publishedBy: text('published_by'),
}, (table, { reference }) => [
  reference(table.templateId, journeysTemplate),
  unique('journeys_template_version_number_unique').on(table.organizationId, table.templateId, table.number),
]);

export const journeysJourney = tenantTable('journeys_journey', {
  kind: enumColumn('kind', JOURNEY_KINDS).notNull(),
  relationshipId: idColumn('relationship_id').notNull(),
  personId: idColumn('person_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  ...classified({
    triggerKind: enumColumn('trigger_kind', TRIGGER_KINDS).notNull(),
    triggerRef: text('trigger_ref').notNull(),
    /** `<kind>:<trigger kind>:<trigger ref>`: one Journey per trigger and kind. */
    triggerKey: text('trigger_key').notNull(),
    templateVersionId: idColumn('template_version_id'),
    /** No template matched and the Pack Block alone was applied: a finding on the board. */
    needsTemplate: boolean('needs_template').notNull().default(false),
    packCode: text('pack_code').notNull(),
    packRelease: text('pack_release').notNull(),
    snapshot: jsonb('snapshot').$type<JourneySnapshot>().notNull(),
    referenceDates: jsonb('reference_dates').$type<Readonly<Record<string, LocalDate>>>().notNull(),
    /** The dates it was opened with: a postponement never erases a missed deadline. */
    originalReferenceDates: jsonb('original_reference_dates').$type<Readonly<Record<string, LocalDate>>>().notNull(),
    state: enumColumn('state', JOURNEY_STATES).notNull(),
    checklistId: idColumn('checklist_id').notNull(),
    openedAt: instantColumn('opened_at').notNull(),
    openedBy: text('opened_by'),
    releasedAt: instantColumn('released_at'),
    completedAt: instantColumn('completed_at'),
    cancelledAt: instantColumn('cancelled_at'),
    cancelReason: text('cancel_reason'),
  }, 'employment'),
  version: integer('version').notNull().default(1),
}, table => [
  unique('journeys_journey_trigger_unique').on(table.organizationId, table.triggerKey),
  index('journeys_journey_relationship_idx').on(table.organizationId, table.relationshipId),
  index('journeys_journey_state_idx').on(table.organizationId, table.state),
]);

export const journeysJourneyItem = tenantTable('journeys_journey_item', {
  journeyId: idColumn('journey_id').notNull(),
  key: text('key').notNull(),
  ...classified({
    phase: text('phase').notNull(),
    itemClass: enumColumn('item_class', ITEM_CLASSES).notNull(),
    required: boolean('required').notNull(),
    origin: enumColumn('origin', ITEM_ORIGINS).notNull(),
    /** A Pack Block item that is never waived, or only recorded as held outside Huvela. */
    waiver: text('waiver').notNull().default('any'),
    applicability: enumColumn('applicability', APPLICABILITIES).notNull(),
    actionKey: text('action_key'),
    actionRef: text('action_ref'),
    taskId: idColumn('task_id').notNull(),
    /**
     * The Task as this group last saw it (its own commands, and the `tasks` events): the board and
     * the Journey view read it here, so they do not depend on who may read the Checklist.
     */
    title: text('title').notNull(),
    titleKey: text('title_key'),
    /** The Journey Role that owns it, when a role does (the overdue-by-role chips). */
    ownerRole: text('owner_role'),
    owners: jsonb('owners').$type<readonly Owner[]>().notNull().default([]),
    taskState: enumColumn('task_state', ITEM_TASK_STATES).notNull().default('open'),
    dueOn: localDateColumn('due_on'),
    /** The first due day it had, kept when a Reference Date moves. */
    originalDueOn: localDateColumn('original_due_on'),
    closedAt: instantColumn('closed_at'),
    waiverReasonClass: enumColumn('waiver_reason_class', WAIVER_CLASSES),
    waiverNote: text('waiver_note'),
    waivedBy: text('waived_by'),
    /** The item a reversal or follow-up Task is about. */
    aboutItem: text('about_item'),
    reversalOutcome: enumColumn('reversal_outcome', REVERSAL_OUTCOMES),
    /** For a Waiver of class `exception`: the day its follow-up Task is due. */
    followUpOn: localDateColumn('follow_up_on'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.journeyId, journeysJourney),
  unique('journeys_journey_item_key_unique').on(table.organizationId, table.journeyId, table.key),
]);

export const journeysJourneyRole = tenantTable('journeys_journey_role', {
  journeyId: idColumn('journey_id').notNull(),
  role: text('role').notNull(),
  ...classified({
    holderPersonId: idColumn('holder_person_id').notNull(),
    boundBy: text('bound_by'),
    boundAt: instantColumn('bound_at').notNull(),
    endedAt: instantColumn('ended_at'),
  }, 'employment'),
}, (table, { reference }) => [
  reference(table.journeyId, journeysJourney),
  index('journeys_journey_role_journey_idx').on(table.organizationId, table.journeyId),
  index('journeys_journey_role_holder_idx').on(table.organizationId, table.holderPersonId),
]);
