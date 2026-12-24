/**
 * Tables of operation group `committee` of the `safety` area, in the `huvela` schema (ADR 0013),
 * prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { Instant, LocalDate } from '../../../kernel/time';
import type { CommitteeSizing, ElectionCalendar } from './ports';

export interface SizingSnapshot extends CommitteeSizing {
  on: LocalDate;
  headcount: number;
  riskGrade: number | null;
  ruleVersion: string | null;
  packRelease: string;
}

export const safetyCommitteeTerm = tenantTable('safety_committee_term', {
  establishmentId: idColumn('establishment_id').notNull(),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  from: localDateColumn('starts_on').notNull(),
  until: localDateColumn('ends_on').notNull(),
  sizing: jsonb('sizing').$type<SizingSnapshot>().notNull(),
}, t => [unique('safety_committee_term_start_unique').on(t.organizationId, t.establishmentId, t.from)]);

export const safetyCommitteeMember = tenantTable('safety_committee_member', {
  termId: idColumn('term_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  personId: classified(idColumn('person_id').notNull(), 'employment'),
  seat: text('seat').$type<'employer' | 'elected'>().notNull(),
  place: text('place').$type<'holder' | 'substitute'>().notNull(),
  office: text('office').$type<'president' | 'vice_president' | 'secretary'>(),
  from: localDateColumn('starts_on').notNull(),
  endOn: localDateColumn('ended_on'),
  reason: classified(text('end_reason'), 'employment'),
  grantId: idColumn('grant_id'),
  version: integer('version').notNull().default(1),
});

export interface ElectionResult {
  on: LocalDate;
  turnout: number[];
  votes: { relationshipId: Id; count: number }[];
  holders: Id[];
  substitutes: Id[];
  minutesId: Id;
}

export const safetyElection = tenantTable('safety_election', {
  termId: idColumn('term_id').notNull(),
  calendar: jsonb('calendar').$type<ElectionCalendar>().notNull(),
  voterRoll: classified(jsonb('voter_roll').$type<Id[]>().notNull(), 'employment'),
  noticeId: idColumn('notice_id'),
  result: classified(jsonb('result').$type<ElectionResult>(), 'employment'),
  challenges: classified(jsonb('challenges').$type<{ on: LocalDate; evidenceId: Id }[]>().notNull(), 'employment'),
  version: integer('version').notNull().default(1),
}, t => [unique('safety_election_term_unique').on(t.organizationId, t.termId)]);

export const safetyCandidacy = tenantTable('safety_candidacy', {
  electionId: idColumn('election_id').notNull(),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'employment'),
  seniorityFrom: localDateColumn('seniority_from').notNull(),
  declaredOn: localDateColumn('declared_on').notNull(),
  recordedAt: instantColumn('recorded_at').notNull(),
}, t => [unique('safety_candidacy_election_unique').on(t.organizationId, t.electionId, t.relationshipId)]);

export interface MinutesAcknowledgement { personId: Id; recordedAt: Instant; paperEvidenceId: Id | null }

export const safetyCommitteeMeeting = tenantTable('safety_committee_meeting', {
  termId: idColumn('term_id').notNull(),
  on: localDateColumn('held_on').notNull(),
  topics: jsonb('topics').$type<string[]>().notNull(),
  attendance: classified(jsonb('attendance').$type<Id[]>().notNull(), 'employment'),
  guestReferences: classified(jsonb('guest_references').$type<Id[]>().notNull(), 'employment'),
  minutesId: idColumn('minutes_id'),
  acknowledgements: classified(jsonb('acknowledgements').$type<MinutesAcknowledgement[]>().notNull(), 'employment'),
  actionIds: jsonb('action_ids').$type<Id[]>().notNull(),
  version: integer('version').notNull().default(1),
});
