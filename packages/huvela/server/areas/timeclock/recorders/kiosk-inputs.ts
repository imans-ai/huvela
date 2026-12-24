import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, TimeZone } from '../../../kernel/time';
import { DIRECTIONS } from '../journal/schema';

export const bind = z.object({ deviceId: Id.schema });
export const credentials = z.object({ code: z.string().trim().min(1).max(100), pin: z.string().max(16) });
export const activation = credentials.extend({ oneTimeCode: z.string().max(16) });
export const punch = credentials.extend({
  idempotencyKey: z.string().trim().min(8).max(100),
  declaredDirection: z.enum(DIRECTIONS).nullable().optional(),
  position: z.object({ latitude: z.number().min(-90).max(90), longitude: z.number().min(-180).max(180), accuracy: z.number().nonnegative().nullable() }).nullable().optional(),
  deviceClock: Instant.schema.nullable().optional(),
  deviceZone: TimeZone.schema.nullable().optional(),
});
export const statement = credentials.extend({ locale: z.string().max(35).nullable().optional() });
export const acknowledgement = statement.extend({
  requestId: Id.schema, version: z.number().int().positive(), contentHash: z.string().regex(/^[0-9a-f]{64}$/), confirmed: z.boolean(),
});
