/**
 * Tables of operation group `spaces` of the `intranet` area, in the `huvela` schema (ADR 0013),
 * prefixed `intranet_`. Re-exported by the area's `schema.ts`.
 *
 * - `intranet_space`: one Space: the Company Space (one per Organization, built in), the Welcome
 *   Space, Communities, the Representatives' Board and Rule-bound Spaces. A Rule-bound Space's
 *   membership is an Audience version of the `audience` kernel evaluated at read time, and its owner
 *   is derived: the Unit Head of the bound unit. Nobody joins or leaves it. A Space is archived,
 *   never deleted by hand.
 *
 * The Audience version and the unit are other modules' rows: stored as opaque ids, checked through
 * their entry points.
 */
import { sql } from 'drizzle-orm';
import { boolean, integer, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { SPACE_KINDS } from '../publications/domain/visibility';

/** A Space's state. `orphaned` belongs to Communities. */
export const SPACE_STATES = ['active', 'orphaned', 'archived'] as const;
export type SpaceState = (typeof SPACE_STATES)[number];

const column = (name: string) => sql.identifier(name);

export const intranetSpace = tenantTable('intranet_space', {
  kind: enumColumn('kind', SPACE_KINDS).notNull(),
  name: text('name').notNull(),
  description: text('description'),
  state: enumColumn('state', SPACE_STATES).notNull().default('active'),
  /** The Audience version whose members belong (a Rule-bound Space); `null` for the Company Space. */
  audienceVersionId: idColumn('audience_version_id'),
  /** The unit whose Unit Head owns the Space by derivation; `null`: no derived owner. */
  boundUnitId: idColumn('bound_unit_id'),
  joinMode: enumColumn('join_mode', ['open', 'closed']),
  showMembers: boolean('show_members').notNull().default(false),
  version: integer('version').notNull().default(1),
}, table => [
  uniqueIndex('intranet_space_company_unique').on(table.organizationId).where(sql`${column('kind')} = 'company'`),
  uniqueIndex('intranet_space_welcome_unique').on(table.organizationId).where(sql`${column('kind')} = 'welcome'`),
]);

export const intranetRepresentativeBoard = tenantTable('intranet_representative_board', {
  spaceId: idColumn('space_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  establishmentId: idColumn('establishment_id'),
  bodyKind: text('body_kind').notNull(),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace), unique('intranet_representative_board_space_unique').on(t.organizationId, t.spaceId)]);

export const intranetRepresentativeAppointment = tenantTable('intranet_representative_appointment', {
  spaceId: idColumn('space_id').notNull(),
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  sourceDocument: classified(text('source_document'), 'internal_content').notNull(),
  recordedBy: classified(text('recorded_by'), 'intranet_activity').notNull(),
  startsOn: localDateColumn('starts_on').notNull(),
  endsOn: localDateColumn('ends_on'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace)]);

export const intranetBoardRemoval = tenantTable('intranet_board_removal', {
  publicationId: idColumn('publication_id').notNull(),
  revisionId: idColumn('revision_id').notNull(),
  reason: text('reason').notNull(),
  proposedBy: text('proposed_by').notNull(),
  approvedBy: text('approved_by'),
  concealedUntil: instantColumn('concealed_until'),
  appealed: boolean('appealed').notNull().default(false),
  restored: boolean('restored').notNull().default(false),
  version: integer('version').notNull().default(1),
}, t => [unique('intranet_board_removal_revision_unique').on(t.organizationId, t.publicationId, t.revisionId)]);

export const intranetCommunitySetting = tenantTable('intranet_community_setting', {
  allowCreation: boolean('allow_creation').notNull(),
}, t => [uniqueIndex('intranet_community_setting_org').on(t.organizationId)]);

export const intranetSpaceMembership = tenantTable('intranet_space_membership', {
  spaceId: idColumn('space_id').notNull(),
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  state: enumColumn('state', ['invited', 'requested', 'member', 'removed']).notNull(),
  since: instantColumn('since').notNull(),
  endedAt: instantColumn('ended_at'),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace), uniqueIndex('intranet_space_membership_person').on(t.organizationId, t.spaceId, t.personId)]);

export const intranetSpaceRole = tenantTable('intranet_space_role', {
  spaceId: idColumn('space_id').notNull(),
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  role: enumColumn('role', ['owner', 'moderator']).notNull(),
  startsAt: instantColumn('starts_at').notNull(),
  endedAt: instantColumn('ended_at'),
  appointedBy: classified(text('appointed_by'), 'intranet_activity').notNull(),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace), uniqueIndex('intranet_space_role_active').on(t.organizationId, t.spaceId, t.personId).where(sql`${column('ended_at')} is null`)]);

export const intranetSpaceLevel = tenantTable('intranet_space_level', {
  spaceId: idColumn('space_id').notNull(),
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  level: enumColumn('level', ['normal', 'following', 'muted']).notNull(),
  lastVisitedAt: instantColumn('last_visited_at').notNull(),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace), uniqueIndex('intranet_space_level_person').on(t.organizationId, t.spaceId, t.personId)]);

export const intranetSpaceRequest = tenantTable('intranet_space_request', {
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  name: text('name').notNull(),
  description: text('description'),
  joinMode: enumColumn('join_mode', ['open', 'closed']).notNull(),
  audienceVersionId: idColumn('audience_version_id'),
  spaceId: idColumn('space_id'),
  state: enumColumn('state', ['pending', 'approved', 'declined']).notNull().default('pending'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.spaceId, intranetSpace)]);
