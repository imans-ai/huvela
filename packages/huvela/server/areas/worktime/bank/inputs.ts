/** Route inputs of the `bank` group, the same shapes as its operations. */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { BANK_MODALITIES, MANUAL_KINDS, NEGATIVE_AT_TERMINATION } from './schema';

const feed = z.enum(['bank', 'pay']);

export const savePlanInput = z.object({
  legalEntityId: Id.schema,
  planId: Id.schema.nullable().optional(),
  code: z.string().min(1).max(40),
  name: z.string().min(1).max(120),
  version: z.object({
    effectiveFrom: LocalDate.schema,
    modality: z.enum(BANK_MODALITIES),
    windowMonths: z.number().int().min(1).max(24),
    feeds: z.object({ overtime_band_1: feed, overtime_band_2: feed, overtime_rest_day: feed, overtime_holiday: feed }),
    creditFactor: z.string().regex(/^\d+(\.\d{1,6})?$/),
    dailyCreditMaxSeconds: z.number().int().min(0).nullable().optional(),
    balanceMaxSeconds: z.number().int().min(0).nullable().optional(),
    negativeMaxSeconds: z.number().int().min(0).optional(),
    negativeAtTermination: z.enum(NEGATIVE_AT_TERMINATION),
    discountBasis: z.string().max(2000).nullable().optional(),
    expiryWarningDays: z.array(z.number().int().min(1).max(120)).max(4).optional(),
  }),
});

export const plansInput = z.object({ legalEntityId: Id.schema.optional() });

export const myBankInput = z.object({ relationshipId: Id.schema.optional() });

export const bankOfInput = z.object({ relationshipId: Id.schema, lens: z.enum(['team', 'time']) });

export const overviewInput = z.object({ legalEntityId: Id.schema.optional(), expiringWithinDays: z.coerce.number().int().min(1).max(365).optional() });

export const manualEntryInput = z.object({
  relationshipId: Id.schema,
  kind: z.enum(MANUAL_KINDS),
  seconds: z.number().int().min(1).max(2000 * 3600).optional(),
  earnedOn: LocalDate.schema.nullable().optional(),
  expiresOn: LocalDate.schema.nullable().optional(),
  reversesEntryId: Id.schema.nullable().optional(),
  vintagesUnknown: z.boolean().optional(),
  reason: z.string().min(1).max(2000),
  documentId: Id.schema.nullable().optional(),
});
