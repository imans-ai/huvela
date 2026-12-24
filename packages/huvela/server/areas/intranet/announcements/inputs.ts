/**
 * The shapes the Read Confirmation routes accept, as zod schemas. Shape only: every rule is the
 * module's, which reports each refused field.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';

export const openInput = z.object({ id: Id.schema, locale: z.string().max(10).nullable().optional(), noticeShown: z.boolean().optional() });

export const confirmInput = z.object({
  publicationId: Id.schema,
  version: z.number().int().min(1),
  variant: z.string().max(10),
  locale: z.string().max(10).nullable().optional(),
});

export const myConfirmationsQuery = z.object({ locale: z.string().max(10).optional() });

export const publicationListQuery = z.object({ publicationId: Id.schema, locale: z.string().max(10).optional() });

export const teamQuery = z.object({ publicationId: Id.schema.optional(), locale: z.string().max(10).optional() });

export const remindInput = z.object({ publicationId: Id.schema });

export const attestInput = z.object({
  publicationId: Id.schema,
  heldOn: LocalDate.schema,
  place: z.string().max(200).nullable().optional(),
  locale: z.string().max(10),
  personIds: z.array(Id.schema).max(200),
  documentId: Id.schema.nullable().optional(),
});

export const disputeInput = z.object({ id: Id.schema, text: z.string().max(2000) });

export const withdrawAttestationInput = z.object({ id: Id.schema });

export const noticeQuery = z.object({ id: Id.schema, locale: z.string().max(10).optional() });

export const alertInput = z.object({ id: Id.schema, reason: z.string().max(1000) });

export const followUpSettingsQuery = z.object({});

export const setFollowUpDetailInput = z.object({ legalEntityId: Id.schema.nullable(), shown: z.boolean() });

/** What a worker presents at a kiosk with every call: their identifier and PIN. */
const kioskWorker = { code: z.string().max(40), pin: z.string().max(20) };

export const kioskConfirmationsInput = z.object({ ...kioskWorker, locale: z.string().max(10).nullable().optional() });

export const kioskConfirmInput = z.object({
  publicationId: Id.schema,
  version: z.number().int().min(1),
  variant: z.string().max(10),
  locale: z.string().max(10).nullable().optional(),
  ...kioskWorker,
}).transform(({ code, pin, ...rest }) => ({ ...rest, worker: { code, pin } }));
