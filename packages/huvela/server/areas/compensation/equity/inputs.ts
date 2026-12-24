import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { EQUITY_ANSWERS } from './schema';

export const list = z.object({}).strict();
export const run = z.object({ runId: Id.schema }).strict();
export const analysisVersion = z.object({ analysisVersionId: Id.schema }).strict();
export const analysis = z.object({
  analysisId: Id.schema.optional(), legalEntityId: Id.schema, title: z.string().trim().min(1).max(200), referenceOn: LocalDate.schema,
  currency: z.string().length(3), reference: z.enum(['female', 'male']), minimum: z.number().int().min(3).max(1000).optional(),
  factor: z.literal('establishment').nullish(),
}).strict();
export const cycle = z.object({ cycleId: Id.schema }).strict();
export const open = z.object({ establishmentId: Id.schema, on: LocalDate.schema, voluntary: z.boolean().optional() }).strict();
export const questionnaire = cycle.extend({ answers: z.record(z.string(), z.enum(EQUITY_ANSWERS)), submittedOn: LocalDate.schema.nullable() });
export const report = cycle.extend({ documentId: Id.schema, receivedOn: LocalDate.schema });
export const publication = cycle.extend({ evidenceDocumentId: Id.schema, publishedOn: LocalDate.schema, url: z.string().max(2000) });
export const actionPlan = cycle.extend({
  title: z.string().trim().min(1).max(200), ownerPersonId: Id.schema, notificationDocumentId: Id.schema, notifiedOn: LocalDate.schema,
  unionParticipation: z.string().max(500).nullish(), employeeParticipation: z.string().max(500).nullish(),
});
