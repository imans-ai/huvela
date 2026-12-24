import { boolean, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import { intranetPublication } from '../publications/schema';

export const intranetPoll = tenantTable('intranet_poll', {
  publicationId: idColumn('publication_id').notNull(),
  question: classified(text('question'), 'internal_content').notNull(),
  options: classified(jsonb('options').$type<string[]>(), 'internal_content').notNull(),
  multiple: boolean('multiple').notNull(),
  closesAt: instantColumn('closes_at').notNull(),
  frozen: boolean('frozen').notNull().default(false),
  counts: jsonb('counts').$type<number[]>().notNull(),
  voters: integer('voters').notNull().default(0),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [reference(t.publicationId, intranetPublication), unique('intranet_poll_publication_unique').on(t.organizationId, t.publicationId)]);

export const intranetPollVote = tenantTable('intranet_poll_vote', {
  pollId: idColumn('poll_id').notNull(),
  personId: classified(idColumn('person_id'), 'intranet_activity').notNull(),
  choices: classified(jsonb('choices').$type<number[]>(), 'intranet_activity').notNull(),
}, (t, { reference }) => [reference(t.pollId, intranetPoll), unique('intranet_poll_vote_person_unique').on(t.organizationId, t.pollId, t.personId)]);
