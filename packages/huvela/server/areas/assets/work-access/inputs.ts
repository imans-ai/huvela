/**
 * The shapes the work-access routes accept, as zod schemas. Shape only: the entry point checks
 * every rule. No route accepts a password, token or recovery code.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant } from '../../../kernel/time';
import { APPROVALS } from './domain/model';

const flag = z.enum(['true', 'false']).optional().transform(value => value === 'true');
const note = (max: number) => z.string().trim().max(max).nullish();
const ids = z.array(Id.schema).max(50);

export const nothing = z.object({});
export const resourcesQuery = z.object({ includeInactive: flag });

export const resourceInput = z.object({
  id: Id.schema.nullish(),
  name: z.string().trim().min(1).max(120),
  kind: z.string().trim().min(1).max(60),
  levels: z.array(z.object({ code: z.string().trim().min(1).max(60), label: z.string().trim().min(1).max(120) })).min(1).max(20),
  approval: z.enum(APPROVALS),
  ownerPersonId: Id.schema.nullish(),
  custodianPersonId: Id.schema.nullish(),
  reviewIntervalDays: z.number().int().min(7).max(730).nullish(),
  provisionerKey: z.string().trim().max(60).nullish(),
  legalEntityIds: ids.optional(),
  active: z.boolean().optional(),
});

export const requestAccessInput = z.object({
  relationshipId: Id.schema,
  workResourceId: Id.schema,
  level: z.string().trim().min(1).max(60),
  accountIdentifier: note(200),
});
export const ownerDecisionInput = z.object({ accessId: Id.schema, approve: z.boolean(), reason: note(500) });
export const activateInput = z.object({ accessId: Id.schema, accountIdentifier: note(200), evidenceDocumentIds: ids.optional() });
export const removalInput = z.object({ accessId: Id.schema, at: Instant.schema.nullish(), reason: z.string().trim().min(1).max(500) });
export const confirmRemovalInput = z.object({ accessId: Id.schema, evidenceDocumentIds: ids.optional() });
export const removalFailedInput = z.object({ accessId: Id.schema, note: z.string().trim().min(1).max(1000) });
export const claimInput = z.object({ accessId: Id.schema });
export const reviewInput = z.object({ reviewId: Id.schema, answer: z.enum(['keep', 'remove']), note: note(1000) });
export const ofRelationshipQuery = z.object({ relationshipId: Id.schema.optional(), personId: Id.schema.optional(), includeClosed: flag });
export const accessQueueQuery = z.object({ legalEntityId: Id.schema.optional() });
