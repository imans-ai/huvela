/**
 * Tables of operation group `fitness` of the `occupational-health` area, in the `huvela` schema
 * (ADR 0013), prefixed `ohealth_`. Re-exported by the area's `schema.ts`.
 */
import { boolean, jsonb, text, unique } from 'drizzle-orm/pg-core';
import { classified, enumColumn, idColumn, localDateColumn, tenantTable } from '../../../db/schema/columns';
import { exam, type Physician } from '../exams/schema';
import type { Restriction } from './domain/fitness';

const health = 'health_occupational';
export const determination = tenantTable('ohealth_determination', {
  examId: idColumn('exam_id').notNull(),
  official: classified(text('official').notNull(), health),
  conclusion: classified(enumColumn('conclusion', ['fit', 'unfit']).notNull(), health),
  functionCode: classified(text('function_code').notNull(), health),
  activities: classified(jsonb('activities').$type<string[]>().notNull(), health),
  determinedOn: classified(localDateColumn('determined_on').notNull(), health),
  validUntil: classified(localDateColumn('valid_until'), health),
  physician: classified(jsonb('physician').$type<Physician>().notNull(), health),
  restrictions: classified(jsonb('restrictions').$type<Restriction[]>().notNull(), health),
  certificateId: classified(idColumn('certificate_id').notNull(), health),
  certificateVersionId: classified(idColumn('certificate_version_id'), health),
  clinical: classified(boolean('clinical').notNull(), health),
  correctsId: idColumn('corrects_id'),
}, (t, { reference }) => [reference(t.examId, exam), unique('ohealth_determination_corrects_unique').on(t.organizationId, t.correctsId)]);
