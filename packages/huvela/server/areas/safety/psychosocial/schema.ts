/**
 * Tables of operation group `psychosocial` of the `safety` area, in the `huvela` schema (ADR 0013),
 * prefixed `safety_`. Re-exported by the area's `schema.ts`.
 */
import { integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, idColumn, instantColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import type { SignerSnapshot } from '../programmes/schema';
import type { Instrument, Scope } from './inputs';

export type State = 'planned' | 'collecting' | 'analysing' | 'concluded';
export type Method = 'survey' | 'qualitative';
export type EvidenceKind = 'document' | 'climate_theme' | 'goal_statistics';
export interface Group { id: string; unitId: Id | null; label: string }

export const assessmentTable = tenantTable('safety_psychosocial_assessment', {
  title: text('title').notNull(),
  scope: jsonb('scope').$type<Scope>().notNull(),
  legalEntityId: idColumn('legal_entity_id'),
  unitId: idColumn('unit_id'),
  professionalId: idColumn('professional_id').notNull(),
  method: text('method').$type<Method>().notNull(),
  state: text('state').$type<State>().notNull(),
  instrument: jsonb('instrument').$type<Instrument>(),
  collectionId: idColumn('collection_id'),
  minimum: integer('minimum'),
  groups: jsonb('groups').$type<Group[]>().notNull(),
  openedAt: instantColumn('opened_at'),
  closedAt: instantColumn('closed_at'),
  concludedAt: instantColumn('concluded_at'),
  version: integer('version').notNull().default(1),
});

export const evidenceTable = tenantTable('safety_psychosocial_evidence', {
  assessmentId: idColumn('assessment_id').notNull(),
  kind: text('kind').$type<EvidenceKind>().notNull(),
  referenceId: idColumn('reference_id').notNull(),
  referenceKey: text('reference_key').notNull(),
});

export const conclusionTable = tenantTable('safety_psychosocial_conclusion', {
  assessmentId: idColumn('assessment_id').notNull(),
  factor: text('factor').notNull(),
  level: text('level').notNull(),
  basis: text('basis').notNull(),
  evidenceIds: jsonb('evidence_ids').$type<Id[]>().notNull(),
  signer: classified(jsonb('signer').$type<SignerSnapshot>().notNull(), 'directory', 'employment'),
}, t => [unique('safety_psychosocial_factor_unique').on(t.organizationId, t.assessmentId, t.factor)]);

export const summaryTable = tenantTable('safety_psychosocial_summary', {
  assessmentId: idColumn('assessment_id').notNull(),
  text: text('text').notNull(),
  actionIds: jsonb('action_ids').$type<Id[]>().notNull(),
  releasedAt: instantColumn('released_at').notNull(),
}, t => [unique('safety_psychosocial_summary_unique').on(t.organizationId, t.assessmentId)]);

export const settingsTable = tenantTable('safety_psychosocial_settings', {
  minimum: integer('minimum').notNull(),
}, t => [unique('safety_psychosocial_settings_org_unique').on(t.organizationId)]);
