/**
 * The shapes the routes of operation group `observations` accept, as zod schemas (the screens mirror
 * them in their forms). Shape only: every rule is checked by the commands. A direct assessment
 * is the only source a route accepts; released review results come from `performance` alone.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const text = z.string().max(2000);

export const directAssessmentInput = z.object({
  source: z.object({ kind: z.literal('direct') }),
  relationshipId: Id.schema,
  assessedOn: LocalDate.schema.nullish(),
  levels: z.array(z.object({ competencyVersionId: Id.schema, level: z.number().int().min(1).max(7), note: text })).min(1).max(50),
});

export const responseInput = z.object({ assessmentId: Id.schema, response: text });

export const declareInput = z.object({ competencyId: Id.schema, note: text.nullish(), observedOn: LocalDate.schema.nullish() });

export const personObservationsQuery = z.object({ personId: Id.schema });

export const compareQuery = z.object({ relationshipId: Id.schema, targetJobId: Id.schema, date: LocalDate.schema.optional(), leads: flag });

/** Strict: the matrix takes no order or sort, so nothing can rank its rows. */
export const teamMatrixQuery = z.object({ managerRelationshipId: Id.schema.optional(), date: LocalDate.schema.optional(), group: z.string().max(64).optional() }).strict();

export const referenceInput = z.object({ competencyId: Id.schema, reference: z.boolean() });

export const referencePeopleQuery = z.object({ competencyId: Id.schema });

export const tagMappingInput = z.object({ tag: z.string().trim().min(1).max(64), competencyId: Id.schema.nullable() });

export const nothing = z.object({});
