/**
 * The shapes the Issuer and announcement routes accept, as zod schemas (the editor mirrors them).
 * Shape only: categories, languages, Audiences, authority and every rule are checked by the module,
 * which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { CHANGE_KINDS, ISSUER_KINDS, PRIORITIES } from './domain/model';
import { ENROLMENTS } from '../announcements/domain/followup';

const issuerFields = {
  kind: z.enum(ISSUER_KINDS),
  referenceId: Id.schema.nullable().optional(),
  name: z.string().max(400),
  reviewAll: z.boolean().optional(),
};

export const createIssuerInput = z.object(issuerFields);

export const updateIssuerInput = z.object({ id: Id.schema, ...issuerFields });

export const idInput = z.object({ id: Id.schema });

export const issuersQuery = z.object({});

const variant = z.object({
  locale: z.string().max(10),
  title: z.string().max(400),
  bodyHtml: z.string().max(200000),
});

/** A little over the base64 of the largest file the documents kernel takes; it checks the exact limit. */
const file = z.object({
  name: z.string().trim().min(1).max(300),
  content: z.string().min(1).max(7_200_000),
});

/** One attachment of a save: a new file with its renditions, or a current one kept by its Document. */
export const attachment = z.union([
  z.object({ documentId: Id.schema, altText: z.string().max(1000).nullable().optional() }),
  z.object({ file, display: file.nullable().optional(), thumb: file.nullable().optional(), altText: z.string().max(1000).nullable().optional() }),
]);

export const attachments = z.array(attachment).max(20).nullable().optional();

const announcementFields = {
  issuerId: Id.schema.nullable().optional(),
  category: z.string().max(80),
  priority: z.enum(PRIORITIES),
  authoritativeLocale: z.string().max(10),
  variants: z.array(variant).max(3),
  welcomeVisible: z.boolean().optional(),
  /** An Audience definition (checked by the `audience` kernel), `null` for everyone the Space admits, absent to keep it. */
  audience: z.unknown().optional(),
  expiresAt: Instant.schema.nullable().optional(),
  commentsOpen: z.boolean().optional(),
  changeKind: z.enum(CHANGE_KINDS).nullable().optional(),
  changeNote: z.string().max(1000).nullable().optional(),
  /** What the announcement asks of its readers (the Announcements group checks it). */
  readConfirmation: z.object({
    required: z.boolean(),
    dueDays: z.number().int().nullable().optional(),
    enrolment: z.enum(ENROLMENTS).nullable().optional(),
  }).nullable().optional(),
  commonArea: z.boolean().nullable().optional(),
  policyId: Id.schema.nullable().optional(),
  showsChildren: z.boolean().optional(),
  showsIdentifiablePeople: z.boolean().optional(),
  imageAuthorization: z.object({
    reference: z.string().max(500).nullable().optional(),
    documentId: Id.schema.nullable().optional(),
  }).nullable().optional(),
  attachments,
};

export const createAnnouncementInput = z.object({ spaceId: Id.schema.nullable().optional(), ...announcementFields });

export const updateAnnouncementInput = z.object({ id: Id.schema, ...announcementFields });

export const publishInput = z.object({
  id: Id.schema,
  at: Instant.schema.nullable().optional(),
  acknowledged: z.array(z.string().max(60)).max(20).optional(),
});

export const withdrawInput = z.object({ id: Id.schema, reason: z.string().max(1000) });

export const pinInput = z.object({ id: Id.schema, until: Instant.schema.nullable() });

export const publicationQuery = z.object({ id: Id.schema, locale: z.string().max(10).optional() });

export const checkQuery = z.object({ id: Id.schema, at: Instant.schema.optional() });

export const planningQuery = z.object({ from: LocalDate.schema.optional(), to: LocalDate.schema.optional() });

const ids = z.string().max(4000).transform(value => value.split(',').map(item => item.trim()).filter(item => item !== '')).pipe(z.array(Id.schema).min(1).max(100));

export const attachmentLinksQuery = z.object({ ids, rendition: z.enum(['original', 'display', 'thumb']).optional() });
