/**
 * The shapes the balance-adjustment routes accept, as zod schemas (the screens mirror them). Shape
 * only: the lot, access and the quantity rules are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import { ADJUSTMENT_STATES } from './schema';

const quantity = z.string().trim().regex(/^-?\d{1,6}(?:\.\d{1,4})?$/);
const reason = z.string().trim().min(1).max(500);

export const adjustmentInput = z.object({
  relationshipId: Id.schema,
  lotId: Id.schema,
  quantity,
  effectiveOn: LocalDate.schema.nullish(),
  reason,
});

export const restoreInput = z.object({
  relationshipId: Id.schema,
  lotId: Id.schema,
  quantity,
  useBy: LocalDate.schema,
  reason,
});

export const adjustmentRef = z.object({ adjustmentId: Id.schema });

export const listQuery = z.object({
  relationshipId: Id.schema.nullish(),
  state: z.enum(ADJUSTMENT_STATES).nullish(),
});
