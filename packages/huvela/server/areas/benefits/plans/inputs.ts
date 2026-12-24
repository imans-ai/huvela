import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { BENEFIT_KINDS, COUNTING_RULES, DELIVERIES, ENROLMENT_MODES, SOURCES, planTermsSchema } from './terms';

export const createPlan = z.object({ name: z.string().trim().min(1).max(160), kind: z.enum(BENEFIT_KINDS), delivery: z.enum(DELIVERIES), regulatoryProfile: z.string().trim().max(80).optional() });
export const publishVersion = planTermsSchema.extend({
  planId: Id.schema, legalEntityId: Id.schema, from: LocalDate.schema, until: LocalDate.schema.optional(), replacesId: Id.schema.optional(),
  source: z.enum(SOURCES), mode: z.enum(ENROLMENT_MODES), counting: z.enum(COUNTING_RULES),
});
