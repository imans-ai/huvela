/**
 * The shapes the `positions` group's routes accept, as zod schemas (the screens mirror them in their
 * forms). Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { POSITION_STATES } from './schema';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');

export const positionInput = z.object({
  number: z.string().trim().min(1).max(32),
  title: z.string().trim().min(1).max(200),
  unitId: Id.schema,
  jobId: Id.schema,
  establishmentId: Id.schema,
  capacity: z.union([z.string().trim().max(8), z.number()]),
  state: z.enum(POSITION_STATES),
  overlapUntil: LocalDate.schema.nullish(),
  validFrom: LocalDate.schema,
  reason: z.string().trim().max(500).nullish(),
});

export const positionChange = positionInput.extend({ id: Id.schema, kind: z.enum(['change', 'correction']).optional() });

/** People Budget lines to plan Positions for (`createPlannedPositions`). */
export const plannedPositionsInput = z.object({
  budgetVersionRef: z.string().trim().min(1).max(200),
  lines: z.array(z.object({
    budgetLineRef: z.string().trim().min(1).max(200),
    unitId: Id.schema,
    jobId: Id.schema,
    legalEntityId: Id.schema,
    fte: z.union([z.string().trim().max(8), z.number()]),
    from: LocalDate.schema,
    establishmentId: Id.schema.nullish(),
  })).min(1).max(500),
});

export const positionsQuery = z.object({
  on: LocalDate.schema.optional(),
  unitId: Id.schema.optional(),
  occupancy: z.enum(['vacant', 'partly_filled', 'filled']).optional(),
  includeClosed: flag,
});

export const positionQuery = z.object({ id: Id.schema, on: LocalDate.schema.optional() });

export const positionChoicesQuery = z.object({
  on: LocalDate.schema.optional(),
  legalEntityId: Id.schema.optional(),
  includeId: Id.schema.optional(),
});

export const vacanciesQuery = z.object({ on: LocalDate.schema.optional() });

export const nothing = z.object({});
