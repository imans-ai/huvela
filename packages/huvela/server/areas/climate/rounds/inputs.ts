/**
 * The shapes the Round and Series routes accept, as zod schemas (the wizard mirrors them). Shape
 * only: the Audience definition is checked by the `audience` kernel, every other rule by the
 * commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { ROUND_IDENTITY_MODES } from './schema';

const settings = {
  surveyId: Id.schema,
  identityMode: z.enum(ROUND_IDENTITY_MODES),
  audience: z.unknown(),
  dimensions: z.array(z.string().max(40)).max(8),
  unitLevel: z.number().int().nullish(),
  seriesId: Id.schema.nullish(),
};

export const roundDraft = z.object({ roundDraft: z.object({ ...settings, roundId: Id.schema.nullish() }) });

export const scheduleRound = z.object({
  ...settings,
  comparisonRoundId: Id.schema.nullish(),
  shareReportingGroup: z.boolean().optional(),
  roundId: Id.schema.nullish(),
  opensAt: Instant.schema,
  closesAt: Instant.schema,
  shareOn: LocalDate.schema,
});

export const roundId = z.object({ roundId: Id.schema });

export const surveyId = z.object({ surveyId: Id.schema });

export const saveSeries = z.object({
  seriesId: Id.schema.nullish(),
  surveyId: Id.schema,
  cadenceDays: z.number().int(),
});

export const seriesId = z.object({ seriesId: Id.schema });

export const empty = z.object({});
