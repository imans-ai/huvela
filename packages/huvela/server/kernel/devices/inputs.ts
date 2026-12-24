/**
 * The shapes the devices routes accept, as zod schemas (the page mirrors them). Shape only: names,
 * kinds, capabilities and Establishments are checked by the module, which reports each refused
 * path.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { DEVICE_KINDS } from './schema';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');

export const listQuery = z.object({
  establishmentId: Id.schema.optional(),
  kind: z.enum(DEVICE_KINDS).optional(),
  includeRevoked: flag,
});

export const enrolInput = z.object({
  name: z.string().max(200),
  establishmentId: Id.schema,
  kind: z.enum(DEVICE_KINDS),
  capabilities: z.array(z.string().max(100)).max(20),
});

export const rotateInput = z.object({
  id: Id.schema,
}).transform(({ id }) => ({ deviceId: id }));

export const revokeInput = z.object({
  id: Id.schema,
  reason: z.string().max(1000),
}).transform(({ id, reason }) => ({ deviceId: id, reason }));

export const personInput = z.object({
  personId: Id.schema,
});

export const resetInput = z.object({
  personId: Id.schema,
  reason: z.string().max(1000).optional(),
});

export const searchQuery = z.object({
  text: z.string().max(200),
});

export const noInput = z.object({});
