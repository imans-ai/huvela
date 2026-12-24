import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalTime, TimeZone } from '../../../kernel/time';
import { servicesDesk } from '../desk/schema';
import { APPOINTMENT_CLASSES, APPOINTMENT_MODES, type Terms } from './terms';

export const servicesAppointmentType = tenantTable('services_appointment_type', {
  key: text('key').notNull(),
  deskId: idColumn('desk_id').notNull(),
  terms: jsonb('terms').$type<Terms>().notNull(),
  audienceVersionId: idColumn('audience_version_id'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.deskId, servicesDesk), unique('services_appointment_type_key_unique').on(t.organizationId, t.key)]);

export const servicesAvailabilityWindow = tenantTable('services_availability_window', {
  deskId: idColumn('desk_id').notNull(),
  agentId: classified(idColumn('agent_id'), 'employment').notNull(),
  establishmentId: idColumn('establishment_id').notNull(),
  typeKeys: jsonb('type_keys').$type<string[]>().notNull(),
  weekday: integer('weekday').notNull(),
  start: text('start').$type<LocalTime>().notNull(),
  end: text('end').$type<LocalTime>().notNull(),
  zone: text('zone').$type<TimeZone>().notNull(),
  validFrom: localDateColumn('valid_from').notNull(),
  validUntil: localDateColumn('valid_until'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.deskId, servicesDesk), index('services_availability_window_desk_idx').on(t.organizationId, t.deskId)]);

export const servicesAvailabilityBlock = tenantTable('services_availability_block', {
  deskId: idColumn('desk_id').notNull(),
  agentId: classified(idColumn('agent_id'), 'employment').notNull(),
  start: instantColumn('start').notNull(),
  end: instantColumn('end').notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.deskId, servicesDesk), index('services_availability_block_agent_idx').on(t.organizationId, t.agentId, t.start)]);

export const servicesAppointment = tenantTable('services_appointment', {
  typeKey: text('type_key').notNull(),
  deskId: idColumn('desk_id').notNull(),
  personId: classified(idColumn('person_id'), 'employment').notNull(),
  relationshipId: classified(idColumn('relationship_id'), 'employment').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  agentId: classified(idColumn('agent_id'), 'employment').notNull(),
  start: instantColumn('start').notNull(),
  end: instantColumn('end').notNull(),
  busyUntil: instantColumn('busy_until').notNull(),
  zone: text('zone').$type<TimeZone>().notNull(),
  mode: enumColumn('mode', APPOINTMENT_MODES).notNull(),
  state: enumColumn('state', ['booked', 'cancelled', 'completed', 'no_show']).notNull(),
  reason: classified(text('reason'), 'employment'),
  cancellationReason: classified(text('cancellation_reason'), 'employment'),
  cancelledBy: classified(text('cancelled_by'), 'employment'),
  outcomeNote: classified(text('outcome_note'), 'employment'),
  ownerRef: classified(idColumn('owner_ref'), 'health_occupational'),
  requestId: classified(idColumn('request_id'), 'employment'),
  bookedBy: classified(text('booked_by'), 'employment').notNull(),
  companyInitiated: boolean('company_initiated').notNull(),
  retentionTracked: boolean('retention_tracked').notNull().default(false),
  rescheduleRequested: instantColumn('reschedule_requested'),
  history: classified(jsonb('history').$type<{ start: Instant; agentId: Id; changedAt: Instant }[]>(), 'employment').notNull(),
  terms: jsonb('terms').$type<Terms>().notNull(),
  dataClass: enumColumn('data_class', APPOINTMENT_CLASSES).notNull(),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.deskId, servicesDesk), index('services_appointment_person_idx').on(t.organizationId, t.personId, t.start), index('services_appointment_agent_idx').on(t.organizationId, t.agentId, t.start), index('services_appointment_relationship_idx').on(t.organizationId, t.relationshipId, t.start)]);

export const servicesAppointmentSlotClaim = tenantTable('services_appointment_slot_claim', {
  appointmentId: idColumn('appointment_id').notNull(),
  agentId: classified(idColumn('agent_id'), 'employment').notNull(),
  tick: instantColumn('tick').notNull(),
}, (t, { reference }) => [reference(t.appointmentId, servicesAppointment), unique('services_appointment_slot_unique').on(t.organizationId, t.agentId, t.tick), index('services_appointment_slot_appointment_idx').on(t.organizationId, t.appointmentId)]);

export type AppointmentRow = typeof servicesAppointment.$inferSelect;
