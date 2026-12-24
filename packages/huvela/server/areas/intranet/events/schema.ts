import { boolean, index, integer, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { intranetPublication } from '../publications/schema';

export const statuses = ['scheduled', 'postponed', 'cancelled', 'held'] as const;
export const rsvpModes = ['none', 'open', 'invite'] as const;
export const responseStates = ['invited', 'going', 'not_going', 'waitlisted', 'cancelled'] as const;
export const frequencies = ['daily', 'weekly', 'monthly'] as const;

export const intranetEventSeries = tenantTable('intranet_event_series', {
  frequency: enumColumn('frequency', frequencies).notNull(),
  until: localDateColumn('until_on').notNull(),
});

export const intranetEvent = tenantTable('intranet_event', {
  publicationId: idColumn('publication_id').notNull(),
  seriesId: idColumn('series_id'),
  startsAt: instantColumn('starts_at').notNull(),
  endsAt: instantColumn('ends_at').notNull(),
  zone: text('zone').notNull(),
  allDay: boolean('all_day').notNull(),
  status: enumColumn('status', statuses).notNull().default('scheduled'),
  rsvp: enumColumn('rsvp', rsvpModes).notNull(),
  capacity: integer('capacity'),
  inviteAudienceId: idColumn('invite_audience_id'),
  offHours: boolean('off_hours').notNull().default(false),
  reminderDays: integer('reminder_days').notNull().default(1),
  retainedGoing: integer('retained_going').notNull().default(0),
  retainedDeclined: integer('retained_declined').notNull().default(0),
  retainedWaiting: integer('retained_waiting').notNull().default(0),
  ...classified({ place: text('place'), link: text('link'), photographyNotice: text('photography_notice') }, 'internal_content'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [
  reference(table.publicationId, intranetPublication),
  reference(table.seriesId, intranetEventSeries),
  unique('intranet_event_publication_unique').on(table.organizationId, table.publicationId),
  index('intranet_event_window_idx').on(table.organizationId, table.startsAt),
  index('intranet_event_series_idx').on(table.organizationId, table.seriesId),
]);

export const intranetEventOrganiser = tenantTable('intranet_event_organiser', {
  eventId: idColumn('event_id').notNull(),
  ...classified({ personId: idColumn('person_id').notNull() }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.eventId, intranetEvent),
  unique('intranet_event_organiser_unique').on(table.organizationId, table.eventId, table.personId),
]);

export const intranetEventResponse = tenantTable('intranet_event_response', {
  eventId: idColumn('event_id').notNull(),
  ...classified({
    personId: idColumn('person_id').notNull(),
    invited: boolean('invited').notNull().default(false),
    state: enumColumn('state', responseStates).notNull(),
    respondedAt: instantColumn('responded_at'),
    queueOrder: integer('queue_order').notNull().default(0),
    prefersNoPhoto: boolean('prefers_no_photo').notNull().default(false),
  }, 'intranet_activity'),
}, (table, { reference }) => [
  reference(table.eventId, intranetEvent),
  unique('intranet_event_response_unique').on(table.organizationId, table.eventId, table.personId),
  index('intranet_event_response_person_idx').on(table.organizationId, table.personId),
]);
