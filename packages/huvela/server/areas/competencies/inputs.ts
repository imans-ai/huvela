/**
 * The shapes the `competencies` routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { LocalDate } from '../../kernel/time';
import { COMPETENCY_KINDS, SCOPE_KINDS } from './schema';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const localized = (max: number) => z.record(z.string().min(2).max(12), z.string().max(max));
const reason = z.string().trim().max(500).nullish();

export const competencyInput = z.object({
  code: z.string().trim().min(1).max(32),
  name: localized(200),
  description: localized(4000).nullish(),
  kind: z.enum(COMPETENCY_KINDS).nullish(),
  groupCode: z.string().trim().min(1).max(64),
  scaleVersionId: Id.schema,
  behaviours: z.array(z.object({ id: z.string().max(64).nullish(), text: localized(1000) })).max(30).optional(),
  anchors: z.record(z.string().regex(/^[1-7]$/), localized(1000)).nullish(),
  companyValue: z.string().trim().max(64).nullish(),
});

export const competencyChange = competencyInput.extend({ id: Id.schema });

export const competencyRetire = z.object({ id: Id.schema, reason });

export const libraryQuery = z.object({
  includeRetired: flag,
  groupCode: z.string().max(64).optional(),
  kind: z.enum(COMPETENCY_KINDS).optional(),
});

export const competencyQuery = z.object({ id: Id.schema, version: z.coerce.number().int().min(1).optional() });

export const scaleInput = z.object({
  family: z.string().trim().min(1).max(48),
  name: localized(200),
  levels: z.array(z.object({ name: localized(100), anchor: localized(1000) })).min(2).max(7),
  comparableWithPrevious: z.boolean().optional(),
});

export const profileRowsInput = z.object({
  scope: z.object({ kind: z.enum(SCOPE_KINDS), refId: Id.schema.nullish(), secondRefId: Id.schema.nullish() }),
  rows: z.array(z.object({ competencyId: Id.schema, expectedLevel: z.number().int().min(1).max(7) })).max(100),
  validFrom: LocalDate.schema,
  kind: z.enum(['change', 'correction']).optional(),
  reason,
});

export const profilesQuery = z.object({ on: LocalDate.schema.optional() });

export const jobProfileQuery = z.object({ jobId: Id.schema, on: LocalDate.schema.optional(), leads: flag });

export const personStandingQuery = z.object({ personId: Id.schema, on: LocalDate.schema.optional() });

export const historyQuery = z.object({ relationshipId: Id.schema, competencyId: Id.schema });

export const nothing = z.object({});
