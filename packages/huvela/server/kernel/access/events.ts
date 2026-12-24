/**
 * The events the access module publishes (ADR 0008). Other modules subscribe from their composition
 * files: notifications tell reviewers, tasks open the review of a break-glass. Data holds references
 * only.
 */
import { z } from 'zod';
import { Id } from '../ids';
import { Instant } from '../time';
import { defineEventType } from '../outbox';
import { GRANT_KINDS } from './schema';

export const grantCreated = defineEventType('access.grant.created.v1', z.object({ grantId: Id.schema, hostUserId: z.string(), kind: z.enum(GRANT_KINDS) }));

/**
 * A Grant ended. An area Grant's names its issuing area and record, so that the area learns when
 * its Grant was ended by someone else (an administrator in Settings, an offboarding) and re-issues
 * it or flags its record; the area's own ends carry it too, and a handler takes them as already
 * known.
 */
export const grantEnded = defineEventType('access.grant.ended.v1', z.object({
  grantId: Id.schema,
  hostUserId: z.string(),
  issuedBy: z.object({ area: z.string(), resourceKind: z.string(), resourceId: Id.schema }).optional(),
}));

/** A Grant with a maximum duration (a Designated Reviewer's) ends soon: its renewal is the privacy officer's item. */
export const grantExpiryWarned = defineEventType('access.grant.expiryWarned.v1', z.object({ grantId: Id.schema, hostUserId: z.string(), endsAt: Instant.schema }));

export const breakGlassOpened = defineEventType('access.breakGlass.opened.v1', z.object({ grantId: Id.schema, hostUserId: z.string(), endsAt: Instant.schema }));

/** Wake up work waiting for a sign-in. No Host User information leaves Access. */
export const personUserLinked = defineEventType('access.personUser.linked.v1', z.object({ personId: Id.schema }));
