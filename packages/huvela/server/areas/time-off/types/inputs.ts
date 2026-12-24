/**
 * The shapes the group's routes accept, as zod schemas. Shape only: the codes, the categories and
 * the effects are checked by the group and the pack.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { ABSENCE_CATEGORIES, ABSENCE_UNITS, EVIDENCE_RULES, MANAGER_VISIBILITIES, PAY_EFFECTS, REQUEST_MODES } from './ports';

export const typesQuery = z.object({
  legalEntityId: Id.schema,
  on: LocalDate.schema.nullish(),
  includeInactive: z.preprocess(value => value === true || value === 'true', z.boolean()).optional(),
});

export const saveTypeInput = z.object({
  code: z.string().trim().min(1).max(64),
  legalEntityId: Id.schema,
  from: LocalDate.schema,
  labels: z.record(z.string().max(20), z.string().max(200)).nullish(),
  attributes: z.object({
    category: z.enum(ABSENCE_CATEGORIES),
    unit: z.enum(ABSENCE_UNITS),
    requestMode: z.enum(REQUEST_MODES),
    evidence: z.enum(EVIDENCE_RULES),
    evidenceDocumentType: z.string().trim().max(64).nullable(),
    evidenceDeliveryDays: z.number().int().min(0).max(365).nullable(),
    partialDays: z.boolean(),
    openEnd: z.boolean(),
    managerVisibility: z.enum(MANAGER_VISIBILITIES),
    protected: z.boolean(),
  }),
  effects: z.object({
    pay: z.enum(PAY_EFFECTS),
    paidFraction: z.string().trim().max(8).nullable(),
    countsAsService: z.boolean(),
  }).nullish(),
  active: z.boolean().optional(),
});
