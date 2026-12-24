/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms), and
 * the shapes of the four groups' values inside a draft's `facts`. Shape only: references, dates and
 * shares are checked by the group.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { WORK_ARRANGEMENTS } from '../../../../kernel/people-port';
import { LocalDate } from '../../../../kernel/time';
import { REPORTING_MODES } from './domain/placement';

export const workSettingInput = z.object({
  establishmentId: Id.schema.nullish(),
  workLocationId: Id.schema.nullish(),
  arrangement: z.enum(WORK_ARRANGEMENTS).nullish(),
});

export const assignmentInput = z.object({
  unitId: Id.schema.nullish(),
  jobId: Id.schema.nullish(),
  functionJobId: Id.schema.nullish(),
  /** The Position held, while position management is on. */
  positionId: Id.schema.nullish(),
});

export const costAllocationInput = z.object({
  shares: z.array(z.object({ costCentreId: Id.schema, share: z.union([z.string().trim().max(12), z.number()]) })).max(20).nullish(),
});

export const reportingLineInput = z.object({
  mode: z.enum(REPORTING_MODES).nullish(),
  managerRelationshipId: Id.schema.nullish(),
  dottedLineIds: z.array(Id.schema).max(10).nullish(),
});

export const placementQuery = z.object({
  personId: Id.schema,
  on: LocalDate.schema.optional(),
});

export const managerCandidatesQuery = z.object({
  text: z.string().trim().max(100),
  on: LocalDate.schema.optional(),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
