import { enumColumn, classified, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { index, integer, jsonb, text, uniqueIndex } from 'drizzle-orm/pg-core';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { CertificationPolicy } from './model';
import { learningTrainingRecord } from '../records/schema';

export const learningCertification = tenantTable('learning_certification', {
  code: text('code').notNull(),
  effectiveFrom: localDateColumn('effective_from').notNull(),
  policy: jsonb('policy').$type<CertificationPolicy>().notNull(),
}, t => [uniqueIndex('learning_certification_revision_unique').on(t.organizationId, t.code, t.effectiveFrom)]);

const subject = () => ({
  personId: classified(idColumn('person_id').notNull(), 'development'),
  relationshipId: classified(idColumn('relationship_id').notNull(), 'development'),
  legalEntityId: idColumn('legal_entity_id').notNull(),
  certificationCode: classified(text('certification_code').notNull(), 'development'),
});
export const recognitionStates = ['pending', 'accepted', 'needs_complement', 'rejected'] as const;
export const learningRecognition = tenantTable('learning_recognition', {
  ...subject(),
  evidence: classified(jsonb('evidence').$type<{ completedOn: LocalDate; reusedDates: LocalDate[]; minutes: number; note: string; documentIds: Id[]; statedUntil?: LocalDate; complementItemId?: Id }>().notNull(), 'development'),
  state: enumColumn('state', recognitionStates).notNull(),
  version: integer('version').notNull().default(1),
  decidedBy: classified(text('decided_by'), 'development'),
  certificateId: classified(idColumn('certificate_id'), 'development'),
});

export const holdingStates = ['suspended', 'voided'] as const;
export const learningHolding = tenantTable('learning_holding', {
  ...subject(),
  recordId: classified(idColumn('record_id'), 'development'),
  recognitionId: classified(idColumn('recognition_id'), 'development'),
  renewsId: classified(idColumn('renews_id'), 'development'),
  certificationId: idColumn('certification_id'),
  datasetVersion: text('dataset_version'),
  scope: enumColumn('scope', ['person', 'employer'] as const).notNull(),
  from: classified(localDateColumn('valid_from').notNull(), 'development'),
  until: classified(localDateColumn('valid_until'), 'development'),
  anchor: classified(localDateColumn('anchor_date').notNull(), 'development'),
  completedOn: classified(localDateColumn('completed_on').notNull(), 'development'),
  transitions: classified(jsonb('transitions').$type<{ state: typeof holdingStates[number]; on: LocalDate }[]>().notNull(), 'development'),
  version: integer('version').notNull().default(1),
}, (t, { reference }) => [
  reference(t.recordId, learningTrainingRecord), reference(t.recognitionId, learningRecognition), reference(t.certificationId, learningCertification),
  uniqueIndex('learning_holding_record_unique').on(t.organizationId, t.recordId, t.certificationCode),
  uniqueIndex('learning_holding_recognition_unique').on(t.organizationId, t.recognitionId),
  index('learning_holding_person_idx').on(t.organizationId, t.personId, t.certificationCode),
]);

export const retrainingReasons = ['absence_return', 'activity_change', 'procedure_change', 'accident', 'other'] as const;
export type RetrainingReason = typeof retrainingReasons[number];
export type RetrainingScope = { kind: 'relationship' | 'person' | 'establishment' | 'unit' | 'work_location'; id: Id };
export const learningRetraining = tenantTable('learning_retraining', {
  certificationCode: classified(text('certification_code').notNull(), 'development'),
  scope: classified(jsonb('scope').$type<RetrainingScope>().notNull(), 'development'),
  personId: classified(idColumn('person_id'), 'development'),
  reason: classified(enumColumn('reason', retrainingReasons).notNull(), 'development'),
  sourceRef: classified(text('source_ref').notNull(), 'development'),
  from: localDateColumn('effective_from').notNull(),
  due: localDateColumn('due_on').notNull(),
}, t => [uniqueIndex('learning_retraining_source_unique').on(t.organizationId, t.certificationCode, t.sourceRef)]);
