/**
 * The events the group publishes: references only. A restricted request's payload carries no
 * Service key (ADR 0091), so an event never names a confidential Service.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineEventType } from '../../../kernel/outbox';

const base = {
  requestId: Id.schema,
  deskId: Id.schema,
  legalEntityId: Id.schema,
  /** `null` for a restricted request. */
  serviceKey: z.string().nullable(),
};

export const requestSubmitted = defineEventType('services.request.submitted.v1', z.object(base));

export const requestResolved = defineEventType('services.request.resolved.v1', z.object({
  ...base,
  code: z.enum(['answered', 'done', 'declined', 'referred', 'duplicate']),
}));

export const requestCancelled = defineEventType('services.request.cancelled.v1', z.object(base));
export const requestReopened = defineEventType('services.request.reopened.v1', z.object(base));
export const requestClosed = defineEventType('services.request.closed.v1', z.object(base));
export const requestTransferred = defineEventType('services.request.transferred.v1', z.object(base));
export const requestReferred = defineEventType('services.request.referred.v1', z.object(base));
export const documentIssued = defineEventType('services.document.issued.v1', z.object({ requestId: Id.schema, documentId: Id.schema, versionId: Id.schema }));
