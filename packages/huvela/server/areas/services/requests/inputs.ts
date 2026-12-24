/**
 * The shapes the Service Request routes accept, as zod schemas. Shape only: the Service, the
 * relationships, the answers and every rule are checked by the module, which reports each refused
 * field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { AGENT_HOLD_REASONS, AGENT_RESOLUTION_CODES, ASSISTED_CHANNELS, DELIVERY_OUTCOMES, RECORDED_METHODS } from './domain/lifecycle';

const serviceKey = z.string().min(1).max(120);
const answers = z.record(z.string().max(60), z.union([z.string().max(10_000), z.array(z.string().max(60)).max(50), z.number(), z.null()]));
const body = z.string().max(20_000);
const attachments = z.array(z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(4).max(13_981_016).regex(/^[A-Za-z0-9+/]+={0,2}$/),
})).max(5).optional();

export const submitInput = z.object({
  serviceKey,
  relationshipId: Id.schema.nullable().optional(),
  answers,
  attachments,
  subjectRelationshipId: Id.schema.nullable().optional(),
  onBehalfOfRelationshipId: Id.schema.nullable().optional(),
  channel: z.enum(ASSISTED_CHANNELS).nullable().optional(),
});

export const draftInput = z.object({
  serviceKey,
  relationshipId: Id.schema.nullable().optional(),
  answers,
});

export const formQuery = z.object({ key: serviceKey });

export const intakeQuery = z.object({});

export const requestQuery = z.object({ id: Id.schema });
export const reopenInput = requestQuery.extend({ reason: z.string().max(5000) });
export const rateInput = requestQuery.extend({ value: z.enum(['satisfied', 'not_satisfied']), comment: z.string().max(500).nullish() });
export const followUpInput = submitInput.pick({ answers: true, relationshipId: true }).extend({ id: Id.schema });
export const priorityInput = requestQuery.extend({ priority: z.enum(['normal', 'urgent']), reason: z.string().max(500) });
export const levelSettingsQuery = z.object({ deskKey: z.string().optional() });
export const levelSettingsInput = z.object({ enabled: z.boolean(), reopenDays: z.number().int().min(1).max(20) });
export const deskLevelSettingsInput = z.object({ deskKey: z.string(), legalEntityId: Id.schema.nullish(), establishmentId: Id.schema.nullish(),
  escalationPersonId: Id.schema.nullish(), escalationDays: z.number().int().min(1).max(60).nullish(),
});

export const deskListQuery = z.object({ view: z.enum(['open', 'to_tell']).optional() });

/** Each route acts through one lens: the requester's routes under For me, the Desk's under the Service desk. */
const requesterLens = z.literal('requester').default('requester');
const deskLens = z.literal('desk').default('desk');

export const myReplyInput = z.object({ id: Id.schema, body, attachments, lens: requesterLens });
export const deskReplyInput = z.object({ id: Id.schema, body, attachments, lens: deskLens });
export const issueDocumentInput = z.object({ id: Id.schema, templateVersionId: Id.schema, preview: z.boolean().optional() })
  .transform(({ id, templateVersionId, preview }) => ({ requestId: id, templateVersionId, ...(preview === undefined ? {} : { preview }) }));
export const lookupIssuedDocumentInput = z.object({ number: z.string().trim().min(1).max(40) });
export const askInput = z.object({ id: Id.schema, body });
export const noteInput = z.object({ id: Id.schema, body });
export const holdInput = z.object({ id: Id.schema, reason: z.enum(AGENT_HOLD_REASONS) });
export const resumeInput = z.object({ id: Id.schema });
export const resolveInput = z.object({ id: Id.schema, code: z.enum(AGENT_RESOLUTION_CODES), body });
export const myCancelInput = z.object({ id: Id.schema, reason: z.string().max(2000).nullable().optional(), lens: requesterLens });
export const deskCancelInput = z.object({ id: Id.schema, reason: z.string().max(2000), lens: deskLens });
export const deliveryInput = z.object({ id: Id.schema, messageId: Id.schema, method: z.enum(RECORDED_METHODS), outcome: z.enum(DELIVERY_OUTCOMES) });

export const claimInput = z.object({ id: Id.schema });
export const assignInput = z.object({ id: Id.schema, personId: Id.schema.nullable() });

export const routingQuery = z.object({});

const routingCondition = z.object({
  legalEntityId: Id.schema.nullable().optional(),
  establishmentId: Id.schema.nullable().optional(),
  country: z.string().max(10).nullable().optional(),
});
export const routingInput = z.object({
  serviceKey,
  rules: z.array(z.object({ when: routingCondition, desk: z.string().max(60) })).max(100),
});
