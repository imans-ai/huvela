/**
 * Tables of operation group `requirements` of the `safety` area, in the `huvela` schema (ADR 0013),
 * prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { RelationshipPredicate } from '../../../kernel/people-port';
import type { Kind, Rule } from './domain/evaluation';

export const safetyRequirementRule = tenantTable('safety_requirement_rule', {
  code: text('code').notNull(),
  kind: text('kind').$type<Kind>().notNull(),
  target: text('target').notNull(),
  predicates: jsonb('predicates').$type<readonly RelationshipPredicate[]>().notNull(),
  hazards: jsonb('hazards').$type<string[]>().notNull(),
  activities: jsonb('activities').$type<string[]>().notNull(),
  blocks: jsonb('blocks').$type<string[]>().notNull(),
  from: localDateColumn('valid_from').notNull(),
  dueDays: integer('due_days').notNull(),
  intervalDays: integer('interval_days'),
  source: text('source').$type<Rule['source']>().notNull(),
  sourceVersionId: idColumn('source_version_id'),
  version: integer('version').notNull(),
}, t => [unique('safety_requirement_rule_version_unique').on(t.organizationId, t.code, t.version)]);

export const safetyRequirementOutside = tenantTable('safety_requirement_outside', {
  legalEntityId: idColumn('legal_entity_id').notNull(),
  code: text('code').notNull(),
  reason: text('reason').notNull(),
  from: localDateColumn('valid_from').notNull(),
}, t => [unique('safety_requirement_outside_date_unique').on(t.organizationId, t.legalEntityId, t.code, t.from)]);

export const safetyInstruction = tenantTable('safety_instruction', {
  code: text('code').notNull(),
  title: text('title').notNull(),
  from: localDateColumn('valid_from').notNull(),
  groupVersionId: idColumn('group_version_id'),
  activity: text('activity'),
  version: integer('version').notNull(),
}, t => [unique('safety_instruction_version_unique').on(t.organizationId, t.code, t.version)]);
