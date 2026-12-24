/**
 * The shapes the termination worklist's routes accept, as zod schemas (the screens mirror them).
 * Shape only: the commands check every rule.
 */
import { z } from 'zod';
import { Id } from '../../../../kernel/ids';

export const worklistQuery = z.object({ legalEntityId: Id.schema.nullish() });

export const restoreInput = z.object({ effectId: Id.schema, previewToken: z.string().trim().min(1).max(500).nullish() });

export const dismissInput = z.object({ effectId: Id.schema, reason: z.string().trim().min(1).max(500) });
