import { boolean, index, integer, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, instantColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import type { Id } from '../../../kernel/ids';
import { performanceCycle, performanceReview } from '../cycles/schema';
import { performanceConclusion, performanceResultVersion } from '../reviews/schema';
import type { LocalizedText } from '../templates/common';
import type { MatrixDefinition, Placement } from './domain/matrix';

export const performancePotentialScale = tenantTable('performance_potential_scale', {
  name: jsonb('name').$type<LocalizedText>().notNull(),
  labels: jsonb('labels').$type<readonly { code: string; name: LocalizedText }[]>().notNull(),
  publishedAt: instantColumn('published_at').notNull(),
});

export const performanceTalentMatrix = tenantTable('performance_talent_matrix', {
  name: jsonb('name').$type<LocalizedText>().notNull(),
  definition: jsonb('definition').$type<MatrixDefinition>().notNull(),
  publishedAt: instantColumn('published_at').notNull(),
});

export const performanceCalibrationSession = tenantTable('performance_calibration_session', {
  cycleId: idColumn('cycle_id').notNull(),
  name: text('name').notNull(),
  facilitator: classified(idColumn('facilitator').notNull(), 'directory'),
  reviewIds: classified(jsonb('review_ids').$type<Id[]>().notNull(), 'performance'),
  participants: classified(jsonb('participants').$type<Id[]>().notNull(), 'directory'),
  guideline: jsonb('guideline').$type<Record<string, number>>(),
  state: enumColumn('state', ['draft', 'open', 'concluded'] as const).notNull(),
  notes: classified(text('notes'), 'talent'),
  version: integer('version').notNull().default(1),
}, (table, { reference }) => [reference(table.cycleId, performanceCycle)]);

export const performanceCalibrationDecision = tenantTable('performance_calibration_decision', {
  sessionId: idColumn('session_id'),
  reviewId: idColumn('review_id').notNull(),
  conclusionId: idColumn('conclusion_id').notNull(),
  action: enumColumn('action', ['overall', 'potential', 'confirmed', 'sent_back', 'waived'] as const).notNull(),
  previous: classified(text('previous'), 'talent'),
  value: classified(text('value'), 'talent'),
  proposedBy: classified(idColumn('proposed_by'), 'directory'),
  recordedBy: classified(text('recorded_by').notNull(), 'directory'),
  reason: classified(text('reason'), 'talent'),
  recordedAt: instantColumn('recorded_at').notNull(),
}, (table, { reference }) => [
  reference(table.sessionId, performanceCalibrationSession),
  reference(table.reviewId, performanceReview, { onDelete: 'cascade' }),
  reference(table.conclusionId, performanceConclusion, { onDelete: 'cascade' }),
  index('performance_calibration_decision_review_idx').on(table.organizationId, table.reviewId, table.recordedAt, table.id),
]);

export const performanceCalibrationSeen = tenantTable('performance_calibration_seen', {
  reviewId: idColumn('review_id').notNull(),
  conclusionId: idColumn('conclusion_id').notNull(),
  manager: classified(idColumn('manager').notNull(), 'directory'),
  seenAt: instantColumn('seen_at').notNull(),
}, (table, { reference }) => [reference(table.reviewId, performanceReview, { onDelete: 'cascade' }), reference(table.conclusionId, performanceConclusion, { onDelete: 'cascade' }),
  unique('performance_calibration_seen_manager_unique').on(table.organizationId, table.conclusionId, table.manager)]);

export const performanceTalentPlacement = tenantTable('performance_talent_placement', {
  resultVersionId: idColumn('result_version_id').notNull(),
  matrixId: idColumn('matrix_id').notNull(),
  placement: classified(jsonb('placement').$type<Placement>().notNull(), 'talent'),
  potentialCode: classified(text('potential_code'), 'talent'),
  asOf: localDateColumn('as_of').notNull(),
  calibrated: boolean('calibrated').notNull(),
}, (table, { reference }) => [reference(table.resultVersionId, performanceResultVersion, { onDelete: 'cascade' }), reference(table.matrixId, performanceTalentMatrix),
  unique('performance_talent_placement_result_unique').on(table.organizationId, table.resultVersionId)]);
