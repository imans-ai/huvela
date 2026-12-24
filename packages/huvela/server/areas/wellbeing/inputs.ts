import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import { CATEGORIES, KINDS } from './model';

export const empty = z.object({});
export const programme = z.object({ programmeId: Id.schema });
export const save = z.object({
  programmeId: Id.schema.optional(),
  title: z.string().trim().min(1).max(160),
  description: z.string().trim().min(1).max(4000),
  category: z.enum(CATEGORIES),
  kind: z.enum(KINDS),
  providerId: Id.schema,
  audience: z.unknown().optional(),
  startsOn: LocalDate.schema,
  endsOn: LocalDate.schema,
  capacity: z.number().int().positive().max(10000).nullish(),
  link: z.url({ protocol: /^https$/ }).max(2048).refine((value) => {
    const url = new URL(value);
    return !url.username && !url.password;
  }).nullish(),
});

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).optional();
export const report = programme.extend({
  year: z.number().int().min(1900).max(9999),
  quarter: z.number().int().min(1).max(4),
  figures: z.strictObject({ participants: count, sessions: count }).refine(value => Object.values(value).some(cell => cell !== undefined)),
  sourceDocumentId: Id.schema.optional(),
  sourceFile: z.object({ legalEntityId: Id.schema, content: z.string().min(1).max(7000000) }).optional(),
}).refine(input => Boolean(input.sourceDocumentId) !== Boolean(input.sourceFile));
