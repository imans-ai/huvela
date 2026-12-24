import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { Instant, LocalDate } from '../../../kernel/time';
import { prospectOrigins } from './schema';

const contact = z.object({ email: z.string().max(254).nullish(), phone: z.string().max(50).nullish() });
const legalEntity = z.object({ legalEntityId: Id.schema });
const id = z.object({ id: Id.schema });
export const talentInputs = {
  search: legalEntity.partial().extend({ search: z.string().max(160).optional(), tag: z.string().max(80).optional() }),
  review: legalEntity.partial().extend(contact.shape).transform(({ email, phone, legalEntityId }) => ({ legalEntityId, contact: { email, phone } })),
  prospect: legalEntity.extend({ ...contact.shape, name: z.string().max(160).nullish(), origin: z.enum(prospectOrigins) }),
  notice: id.extend({ documentId: Id.schema, versionId: Id.schema }),
  invite: legalEntity.extend({ personId: Id.schema, prospectId: Id.schema.optional(), declaredMinor: z.boolean().optional() }),
  consent: id.extend({ evidenceDocumentId: Id.schema, textDocumentId: Id.schema, textVersionId: Id.schema, expiresOn: LocalDate.schema.optional(),
    givenAt: Instant.schema.optional(), givenBy: z.enum(['subject', 'guardian']).optional(), guardian: z.object({ name: z.string().max(160), relation: z.string().max(100).optional() }).optional(),
  }),
  withdraw: id.extend({ reason: z.string().max(500).optional() }),
  suppress: legalEntity.extend({ ...contact.shape, reason: z.enum(['erasure', 'objection']) }),
};
