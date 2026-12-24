/**
 * The shapes the catalogue, My requests and overlay routes accept, as zod schemas. Shape only:
 * keys, categories, locales, Audiences and every rule are checked by the module, which reports
 * each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { BULLETIN_KINDS, BULLETIN_SURFACES } from './schema';
import { REQUEST_SCOPES } from './domain/catalog';

const serviceKey = z.string().min(1).max(120);

export const catalogQuery = z.object({ relationshipId: Id.schema.optional() });
export const bulletinInput = z.object({
  surface: z.enum(BULLETIN_SURFACES), key: serviceKey.optional(), kind: z.enum(BULLETIN_KINDS),
  from: z.string().transform(value => LocalDate.parse(value)), until: z.string().transform(value => LocalDate.parse(value)),
  texts: z.record(z.string(), z.string().max(800)), audience: z.unknown(),
});

export const serviceQuery = z.object({ key: serviceKey });

export const myRequestsQuery = z.object({
  scope: z.enum(REQUEST_SCOPES).optional(),
  cursor: z.string().max(400).optional(),
});

export const overlaysQuery = z.object({});

export const overrideInput = z.object({
  key: serviceKey,
  hidden: z.boolean().optional(),
  labels: z.record(z.string().max(10), z.string().max(400).nullable()).optional(),
  category: z.string().max(40).nullable().optional(),
  order: z.number().int().nullable().optional(),
  featured: z.boolean().optional(),
  /** An Audience definition (checked by the `audience` kernel), `null` to remove it, absent to keep it. */
  audience: z.unknown().optional(),
});

const deskServiceKey = z.string().min(1).max(60);

export const deskServicesQuery = z.object({});

export const serviceDraftInput = z.object({ key: deskServiceKey, terms: z.unknown() });

export const serviceSettingsInput = z.object({
  key: deskServiceKey,
  labels: z.record(z.string().max(10), z.string().max(400).nullable()).optional(),
  summaries: z.record(z.string().max(10), z.string().max(1000).nullable()).nullable().optional(),
  keywords: z.record(z.string().max(10), z.array(z.string().max(100)).max(50)).nullable().optional(),
  category: z.string().max(40).nullable().optional(),
  deskKey: z.string().max(60).nullable().optional(),
  order: z.number().int().nullable().optional(),
  featured: z.boolean().optional(),
  audience: z.unknown().optional(),
});

export const publishServiceInput = z.object({ key: deskServiceKey });

export const retireServiceInput = z.object({ key: deskServiceKey, reason: z.string().max(1000) });
