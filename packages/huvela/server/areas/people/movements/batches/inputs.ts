/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: types, dates, filters and values are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { BATCH_MOVEMENT_TYPES, BATCH_STATES } from './domain/batches';

const groupValues = z.record(z.string().max(40), z.unknown());

export const filterInput = z.object({
  worklist: z.string().max(80).nullish(),
  filters: z.record(z.string().max(80), z.string().max(200)).nullish(),
  personIds: z.array(Id.schema).max(1000).nullish(),
  relationshipIds: z.array(Id.schema).max(1000).nullish(),
});

export const rowInput = z.object({
  relationshipId: Id.schema,
  changes: groupValues,
});

export const proposeInput = z.object({
  type: z.enum(BATCH_MOVEMENT_TYPES),
  effectiveDate: LocalDate.schema,
  reasonCode: z.string().trim().max(64).nullish(),
  filter: filterInput.nullish(),
  common: groupValues.nullish(),
  rows: z.array(rowInput).max(1000).nullish(),
});

export const batchRef = z.object({ batchId: Id.schema });

export const listQuery = z.object({ state: z.enum(BATCH_STATES).nullish() });

export const removeRowsInput = z.object({
  batchId: Id.schema,
  relationshipIds: z.array(Id.schema).min(1).max(1000),
  reason: z.string().max(500).nullish(),
});

export const addRowsInput = z.object({
  batchId: Id.schema,
  rows: z.array(z.object({ relationshipId: Id.schema, changes: groupValues.nullish() })).min(1).max(1000),
});

export const withdrawInput = z.object({
  batchId: Id.schema,
  reason: z.string().max(500),
});
