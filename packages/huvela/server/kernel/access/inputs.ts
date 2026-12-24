/**
 * The shapes the access routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: every rule is checked by the commands.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../db/schema/columns';
import { listOf, listParams } from '../http';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { MAX_DURATION_MONTHS } from './domain/constraints';
import { GRANT_PAGE_SIZE, GRANT_STATES } from './grants';
import { GRANT_KINDS } from './schema';

const reason = z.string().trim().max(2000);
const optionalText = (max: number) => z.string().trim().max(max).nullish();
const capabilities = z.array(z.string().trim().min(1).max(120)).max(200);
const dataClasses = z.array(z.enum(DATA_CLASSES)).max(DATA_CLASSES.length);
const ids = z.array(Id.schema).max(500).nullish();

const maxDuration = z.object({ months: z.number().int().min(1).max(MAX_DURATION_MONTHS) });

/** Designated Reviewer constraints of a profile: its policy may be left to each Grant (null). */
const profileConstraints = z.object({
  maxDuration: maxDuration.optional(),
  excludeOwnLine: z.boolean().optional(),
  requiresAcceptance: z.object({ policy: Id.schema.nullable() }).optional(),
}).nullish();

const grantConstraints = z.object({
  maxDuration: maxDuration.optional(),
  excludeOwnLine: z.boolean().optional(),
  requiresAcceptance: z.object({ policy: Id.schema }).optional(),
}).nullish();

export const none = z.object({});

export const userSearch = z.object({
  ...listParams,
  linked: listOf(['linked', 'not_linked']),
  grants: listOf(['with', 'without']),
});

export const byId = z.object({ id: Id.schema });

const description = optionalText(1000);

export const profileInput = z.object({
  name: z.string().trim().min(1).max(200),
  description,
  capabilities,
  dataClasses,
  aggregateEntitlements: capabilities.optional(),
  note: optionalText(500),
  constraints: profileConstraints,
});

/** The route's `[id]` is the profile's id. */
export const profileVersionInput = z.object({
  id: Id.schema,
  name: z.string().trim().min(1).max(200).optional(),
  description: description.optional(),
  capabilities,
  dataClasses,
  aggregateEntitlements: capabilities.optional(),
  note: optionalText(500),
  constraints: profileConstraints,
}).transform(({ id, ...rest }) => ({ profileId: id, ...rest }));

/** The route's `[id]` is the profile copied. */
export const duplicateInput = z.object({ id: Id.schema, name: z.string().trim().min(1).max(200) });

export const grantInput = z.object({
  userId: z.string().trim().min(1).max(200),
  profileId: Id.schema,
  kind: z.enum(['standard', 'temporary']).optional(),
  legalEntityIds: ids,
  unitIds: ids,
  justification: optionalText(2000),
  from: LocalDate.schema.nullish(),
  until: LocalDate.schema.nullish(),
  reason: reason.min(1),
  constraints: grantConstraints,
});

export const grantFilter = z.object({
  state: z.enum([...GRANT_STATES, 'current', 'all']).optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  profileId: Id.schema.optional(),
  kind: z.enum(GRANT_KINDS).optional(),
});

/** A query string's numbers arrive as text. */
const whole = (max: number) => z.coerce.number().int().min(1).max(max).optional();

/** Ids in a query string, separated by commas. */
const idList = z.string().max(8000)
  .transform(text => text.split(',').map(item => item.trim()).filter(Boolean))
  .pipe(z.array(Id.schema).max(200))
  .optional();

export const grantSearch = z.object({
  q: z.string().trim().max(200).optional(),
  profileMatches: idList,
  state: z.enum([...GRANT_STATES, 'current', 'all']).optional(),
  userId: z.string().trim().min(1).max(200).optional(),
  profileId: Id.schema.optional(),
  kind: z.enum(GRANT_KINDS).optional(),
  legalEntityId: Id.schema.optional(),
  page: whole(100_000),
  pageSize: whole(GRANT_PAGE_SIZE.max),
});

export const endInput = z.object({ id: Id.schema, reason: optionalText(2000) });

export const breakGlassInput = z.object({
  reason: reason.min(1),
  profileId: Id.schema.nullish(),
  legalEntityIds: ids,
  hours: z.number().int().min(1).max(24).nullish(),
});

export const linkInput = z.object({ userId: z.string().trim().min(1).max(200), personId: Id.schema, reason: optionalText(2000) });

export const searchInput = z.object({ text: z.string().max(200) });

export const personaInput = z.object({ key: z.string().trim().min(1).max(60) });
