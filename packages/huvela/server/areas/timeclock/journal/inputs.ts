/** Route inputs of the `journal` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { DIRECTIONS } from './schema';

export const punchInput = z.object({
  relationshipId: Id.schema.optional(),
  collector: z.enum(['web', 'mobile']),
  idempotencyKey: z.string().min(8).max(100),
  declaredDirection: z.enum(DIRECTIONS).nullable().optional(),
  position: z.object({
    latitude: z.number().min(-90).max(90),
    longitude: z.number().min(-180).max(180),
    accuracy: z.number().min(0).max(100000).nullable(),
  }).nullable().optional(),
  deviceClock: Instant.schema.nullable().optional(),
  deviceZone: TimeZone.schema.nullable().optional(),
});

export const myTimeInput = z.object({ relationshipId: Id.schema.optional() });

export const myPunchesInput = z.object({
  relationshipId: Id.schema.optional(),
  before: Instant.schema.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const receiptInput = z.object({ journalId: Id.schema });

export const journalInput = z.object({
  recorderId: Id.schema,
  from: LocalDate.schema.optional(),
  to: LocalDate.schema.optional(),
  afterSequence: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const recorderRef = z.object({ recorderId: Id.schema });

export const verifyInput = z.object({ recorderId: Id.schema, fromSequence: z.coerce.number().int().min(1).optional() });

export const rawExportInput = z.object({ recorderId: Id.schema, from: LocalDate.schema, to: LocalDate.schema });

export const nothing = z.object({});
