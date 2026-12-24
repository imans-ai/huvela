/**
 * The shapes the documents routes accept, as zod schemas (the screens mirror them). Shape only: the
 * file's type and size, the lifecycle and every access rule are checked by the module. A client
 * always sends an upload (base64); only server code may store generated output.
 */
import { z } from 'zod';
import { DATA_CLASSES } from '../../db/schema/columns';
import { DAY_KINDS } from '../calendar';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { ACCEPTANCE_LEVELS } from './domain/acceptance';
import { RENDITIONS } from './domain/renditions';

/** A little over the base64 of the largest file accepted; the module checks the exact limit. */
const file = z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(1).max(7_200_000),
});

const text = (max: number) => z.string().trim().max(max);

/** Images made from the file, stored with its version. */
const renditions = z.object({ display: file.optional(), thumb: file.optional() });

export const storeInput = z.object({
  type: z.string().trim().min(1).max(120),
  personId: Id.schema.nullish(),
  relationshipId: Id.schema.nullish(),
  legalEntityId: Id.schema.nullish(),
  subject: z.object({ kind: z.string().trim().min(1).max(120), id: Id.schema }).nullish(),
  dataClass: z.enum(DATA_CLASSES),
  retentionRule: text(120).nullish(),
  expiresOn: LocalDate.schema.nullish(),
  title: text(200).nullish(),
  file,
  renditions: renditions.nullish(),
  issue: z.boolean().optional(),
});

export const versionInput = z.object({
  documentId: Id.schema,
  file,
  renditions: renditions.nullish(),
  reason: text(500).nullish(),
  expiresOn: LocalDate.schema.nullable().optional(),
  issue: z.boolean().optional(),
});

export const reviewInput = z.object({ documentId: Id.schema, versionId: Id.schema });

export const rejectInput = reviewInput.extend({ reason: text(500).min(1) });

export const getInput = z.object({ documentId: Id.schema, reason: text(500).optional() })
  .transform(({ documentId, reason }) => ({ id: documentId, ...(reason ? { reason } : {}) }));

export const ofInput = z.object({
  personId: Id.schema.optional(),
  relationshipId: Id.schema.optional(),
  subjectKind: z.string().trim().min(1).max(120).optional(),
  subjectId: Id.schema.optional(),
}).transform(({ subjectKind, subjectId, ...rest }) => ({
  ...rest,
  subject: subjectKind && subjectId ? { kind: subjectKind, id: subjectId } : null,
}));

export const expiringInput = z.object({
  withinDays: z.coerce.number().int().min(0).max(366).optional(),
  legalEntityId: Id.schema.optional(),
});

export const linkInput = z.object({
  versionId: Id.schema,
  rendition: z.enum(RENDITIONS).optional(),
  inline: z.boolean().optional(),
  reason: text(500).optional(),
});

/** A due date a number of calendar or business days after the anchor (the rule the screens offer). */
const dueRule = z.object({
  kind: z.literal('relative'),
  amount: z.number().int().min(0).max(366),
  unit: z.enum(['calendar_days', 'business_days']),
  direction: z.literal('after'),
  dayKind: z.enum(DAY_KINDS).optional(),
});

export const requestInput = z.object({
  type: z.string().trim().min(1).max(120),
  personId: Id.schema.nullish(),
  relationshipId: Id.schema.nullish(),
  legalEntityId: Id.schema.nullish(),
  dataClass: z.enum(DATA_CLASSES),
  due: dueRule,
  anchor: LocalDate.schema.nullish(),
  taskId: Id.schema.nullish(),
});

export const fulfilInput = z.object({
  requestId: Id.schema,
  file,
  title: text(200).nullish(),
  expiresOn: LocalDate.schema.nullish(),
});

export const cancelInput = z.object({ requestId: Id.schema, reason: text(500).nullish() });

export const personInput = z.object({ personId: Id.schema });

export const nothing = z.object({});

export const submitOwnInput = z.object({
  type: z.string().trim().min(1).max(120),
  file,
  title: text(200).nullish(),
  expiresOn: LocalDate.schema.nullish(),
});

// ---------------------------------------------------------------------------------------------
// Acceptance, templates and policies

const level = z.enum(ACCEPTANCE_LEVELS);
const locale = z.string().trim().max(10).nullish();
const sha256 = z.string().trim().regex(/^[0-9a-fA-F]{64}$/);

export const acceptInput = z.object({
  requestId: Id.schema,
  contentHash: sha256,
  locale,
  confirmed: z.boolean(),
});

export const showInput = z.object({ requestId: Id.schema, locale });

export const withdrawInput = z.object({ requestId: Id.schema, reason: text(500).nullish() });

export const evidenceInput = z.object({ acceptanceId: Id.schema });

export const requestAcceptanceInput = z.object({
  documentId: Id.schema,
  personId: Id.schema,
  relationshipId: Id.schema.nullish(),
  level: level.nullish(),
  agreedValue: text(500).nullish(),
});

/** A template body: plain text with `{{ field.key }}` Merge Fields; the module checks the fields. */
const body = z.string().max(100_000);

export const createTemplateInput = z.object({
  code: z.string().trim().min(2).max(60),
  name: text(200).min(1),
  type: z.string().trim().max(120).nullish(),
  dataClass: z.enum(DATA_CLASSES),
  title: text(200).min(1),
  body,
});

export const publishTemplateInput = z.object({ templateId: Id.schema, title: text(200).min(1), body });

export const templateInput = z.object({ templateId: Id.schema });

const member = z.object({ personId: Id.schema.nullish(), relationshipId: Id.schema.nullish() });

/** An Audience version a member list is taken from. */
const audienceRef = z.object({ audienceId: Id.schema, version: Id.schema });

/** A policy's member list: people given by hand, or an Audience version. */
const members = z.union([
  z.object({ list: z.array(member).max(5000) }).strict(),
  z.object({ audience: audienceRef }).strict(),
]);

export const createPolicyInput = z.object({
  legalEntityId: Id.schema,
  title: text(200).min(1),
  text: z.string().max(100_000),
  level: level.nullish(),
  members,
  language: z.string().trim().max(20).nullish(),
});

export const publishPolicyInput = z.object({
  policyId: Id.schema,
  text: z.string().max(100_000),
  reason: text(500).min(1),
  title: text(200).nullish(),
  language: z.string().trim().max(20).nullish(),
  audience: audienceRef.nullish(),
});

export const policyMembersInput = z.object({ policyId: Id.schema, members: z.array(member).min(1).max(5000) });

export const removePolicyMemberInput = z.object({ policyId: Id.schema, personId: Id.schema });

export const policyInput = z.object({ policyId: Id.schema });

export const candidatesInput = z.object({ text: z.string().max(100) });

// ---------------------------------------------------------------------------------------------
// Acceptances on behalf, ceremonies and Required Signers

const ids = z.array(Id.schema).min(1).max(50);

/** The scanned copy: an upload, or an issued Document already stored. */
const signedDocument = z.union([
  z.object({ documentId: Id.schema }),
  z.object({ file, title: text(200).nullish(), dataClass: z.enum(DATA_CLASSES).nullish() }),
]);

const onBehalf = {
  outcome: z.enum(['signed', 'refused', 'unable']),
  signedDocument: signedDocument.nullish(),
  signedOn: LocalDate.schema.nullish(),
  witnesses: z.array(text(200)).max(5).nullish(),
  note: text(1000).nullish(),
  locale,
};

export const onBehalfInput = z.object({ requestId: Id.schema, ...onBehalf })
  .transform(({ requestId, ...rest }) => ({ acceptanceId: requestId, ...rest }));

/** A comma-separated list of request ids in the query string (`?ids=a,b`). */
const idList = z.string().max(2000).transform(value => value.split(',').map(item => item.trim()).filter(item => item !== '')).pipe(ids);

export const ceremonyShowInput = z.object({ ids: idList, locale })
  .transform(({ ids: acceptanceIds, locale: asked }) => ({ acceptanceIds, locale: asked ?? null }));

export const ceremonyInput = z.object({ acceptanceIds: ids, hash: sha256, locale, confirmed: z.boolean() })
  .transform(({ acceptanceIds, ...ceremony }) => ({ acceptanceIds, ceremony: { means: 'in_app' as const, ...ceremony } }));

export const ceremonyOnBehalfInput = z.object({ acceptanceIds: ids, ...onBehalf })
  .transform(({ acceptanceIds, ...ceremony }) => ({ acceptanceIds, ceremony: { means: 'on_behalf' as const, ...ceremony } }));

const signer = z.union([
  z.object({ role: text(60).min(1), external: z.object({ name: text(200).min(1) }) }),
  z.object({ role: text(60).min(1), personId: Id.schema.nullish(), relationshipId: Id.schema.nullish(), level: level.nullish() }),
]);

export const signersInput = z.object({ versionId: Id.schema });

export const requireSignersInput = z.object({ versionId: Id.schema, signers: z.array(signer).min(1).max(20) });

export const signatureInput = z.object({ signerId: Id.schema, ...onBehalf })
  .transform(rest => ({ ...rest, means: 'on_behalf' as const }));
