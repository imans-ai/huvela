/**
 * The shapes the import routes accept, as zod schemas (the screens mirror them). Shape only: the
 * limits on files and rows, the mapping and every rule are checked by the commands.
 */
import { z } from 'zod';
import { listOf, listOfText, listParams, periodParams } from '../http';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { PREVIEW_FILTERS } from './runs';
import { RUN_MODES, RUN_STATES } from './schema';

const code = z.string().trim().min(1).max(120);
const labels = z.record(code, z.record(code, z.string().max(200))).optional();

export const startRunInput = z.object({
  files: z.array(z.object({
    name: z.string().trim().min(1).max(200),
    content: z.string().max(8_000_000),
  })).min(1).max(10),
  mode: z.enum(RUN_MODES),
  cutoverDate: LocalDate.schema,
  historyCompleteSince: LocalDate.schema.nullish(),
  labels,
});

export const runInput = z.object({ runId: Id.schema });

export const mapColumnsInput = z.object({
  runId: Id.schema,
  files: z.array(z.object({
    sheet: code.nullable(),
    columns: z.array(code.nullable()).max(200),
  })).min(1).max(10),
});

export const previewInput = z.object({
  runId: Id.schema,
  sheet: code.optional(),
  cursor: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  filter: z.enum(PREVIEW_FILTERS).optional(),
  issue: code.optional(),
});

export const listInput = z.object({
  ...listParams,
  ...periodParams,
  state: listOf(RUN_STATES),
  mode: listOf(RUN_MODES),
  sheet: listOfText,
});

export const nothing = z.object({});
