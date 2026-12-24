/**
 * The shapes the group's routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the rules are the group's.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';

export const personParam = z.object({ personId: Id.schema });

export const mergePreviewQuery = z.object({ survivorId: Id.schema, absorbedId: Id.schema });

export const mergeInput = z.object({
  survivorId: Id.schema,
  absorbedId: Id.schema,
  reason: z.string().max(1000),
});

export const retainedReadInput = z.object({
  personId: Id.schema,
  reason: z.string().max(500).nullish(),
});

export const deleteDraftInput = z.object({
  relationshipId: Id.schema,
  reason: z.string().max(500),
});
