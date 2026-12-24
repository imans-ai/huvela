/**
 * The shapes the `definitions` group's routes accept, as zod schemas (the settings page mirrors
 * them). Shape only: the rules are checked by the commands.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { LocalDate } from '../../../kernel/time';
import { COMPLETION_EVIDENCE } from '../register/domain/obligation';
import { ANCHORS, FILERS, ORGANIZATION_TRIGGERS } from './domain/definitions';

const dayKind = z.enum(['labour', 'banking']);
const shift = z.enum(['none', 'earlier', 'later']);

const ruleInput = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('relative'), amount: z.number().int(), unit: z.enum(['calendar_days', 'business_days']), direction: z.enum(['after', 'before']), dayKind, shift }),
  z.object({ kind: z.literal('day_of_month'), day: z.number().int(), months: z.number().int(), dayKind, shift }),
  z.object({ kind: z.literal('last_business_day'), months: z.number().int(), dayKind }),
]);

export const definitionsQuery = z.object({ legalEntityId: Id.schema.optional(), on: LocalDate.schema.optional() });

export const definitionInput = z.object({
  code: z.string().trim().min(2).max(64),
  name: z.string().trim().min(1).max(120),
  family: z.string().trim().max(80).nullish(),
  counterparty: z.string().trim().min(1).max(120),
  legalEntityIds: z.array(Id.schema).max(200).nullish(),
  trigger: z.enum(ORGANIZATION_TRIGGERS),
  recurrenceMonth: z.number().int().min(1).max(12).nullish(),
  anchor: z.enum(ANCHORS),
  rule: ruleInput,
  leadDays: z.number().int().min(0).max(90).nullish(),
  completion: z.enum(COMPLETION_EVIDENCE),
  legalReference: z.string().trim().max(200).nullish(),
  activeFrom: LocalDate.schema,
  activeUntil: LocalDate.schema.nullish(),
});

export const definitionChange = definitionInput.extend({ definitionId: Id.schema }).transform(({ definitionId, ...rest }) => ({ ...rest, id: definitionId }));

export const filersQuery = z.object({ legalEntityId: Id.schema, on: LocalDate.schema.optional() });

export const filerInput = z.object({
  legalEntityId: Id.schema,
  filingFamily: z.string().trim().min(1).max(40),
  eventType: z.string().trim().min(1).max(40).nullish(),
  externalPartyId: Id.schema.nullish(),
  filer: z.enum(FILERS),
  from: LocalDate.schema,
  reason: z.string().trim().max(500).nullish(),
});
