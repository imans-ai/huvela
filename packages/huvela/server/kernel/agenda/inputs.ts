/**
 * The shapes the agenda routes accept, as zod schemas (the screens mirror them). Shape only: the
 * queries and commands check every rule.
 */
import { z } from 'zod';
import { DAY_KINDS, SHIFTS } from '../calendar';
import { Id } from '../ids';
import { LocalDate } from '../time';
import { type ResponsibleFilter, TIMINGS } from './domain/agenda';
import { ITEM_KINDS } from './ports';
import { MARK_COMPLETIONS } from './schema';

/** A comma-separated list in a query string. */
const list = <T extends z.ZodType<unknown, string>>(item: T, max: number) =>
  z.string().max(4000).transform(value => value.split(',').filter(entry => entry.length > 0)).pipe(z.array(item).max(max));

const familyCode = z.string().trim().min(1).max(80).regex(/^([a-z][a-z0-9-]*\.)?[a-z][a-z0-9_]*$/);

export const itemsQuery = z.object({
  from: LocalDate.schema,
  to: LocalDate.schema,
  legalEntityIds: list(Id.schema, 100).optional(),
  families: list(familyCode, 100).optional(),
  responsible: z.string().max(200).regex(/^(me|unassigned|external|profile:[a-z0-9_.-]+|person:[0-9a-f-]{36})$/).transform(value => value as ResponsibleFilter).optional(),
  timing: list(z.enum(TIMINGS), TIMINGS.length).optional(),
});

const holder = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('profile'), profile: z.string().trim().min(1).max(80) }),
  z.object({ kind: z.literal('person'), personId: Id.schema }),
  z.object({ kind: z.literal('external'), name: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal('nobody') }),
]);

const shift = z.enum(SHIFTS);
const dayKind = z.enum(DAY_KINDS);

const rule = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('relative'),
    amount: z.number().int().min(0).max(366),
    unit: z.enum(['calendar_days', 'business_days']),
    direction: z.enum(['after', 'before']),
    dayKind: dayKind.optional(),
    shift: shift.optional(),
  }),
  z.object({ kind: z.literal('day_of_month'), day: z.number().int().min(1).max(31), months: z.number().int().min(0).max(12), dayKind, shift }),
  z.object({ kind: z.literal('last_business_day'), months: z.number().int().min(0).max(12), dayKind }),
]);

const schedule = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('once'), date: LocalDate.schema }),
  z.object({ kind: z.literal('monthly'), rule }),
  z.object({ kind: z.literal('yearly'), month: z.number().int().min(1).max(12), rule }),
]);

export const organizationItemInput = z.object({
  id: Id.schema.nullish(),
  legalEntityId: Id.schema,
  establishmentId: Id.schema.nullish(),
  title: z.string().trim().min(1).max(200),
  family: familyCode.nullish(),
  kind: z.enum(ITEM_KINDS),
  schedule,
  responsible: holder.nullish(),
  activeFrom: LocalDate.schema,
  activeTo: LocalDate.schema.nullish(),
  note: z.string().trim().max(2000).nullish(),
});

export const organizationItemsQuery = z.object({
  legalEntityId: Id.schema.optional(),
  includeRemoved: z.enum(['true', 'false']).transform(value => value === 'true').optional(),
});

export const removalInput = z.object({ id: Id.schema, reason: z.string().trim().max(500).nullish() });

export const responsibilitiesQuery = z.object({ legalEntityId: Id.schema, on: LocalDate.schema.optional() });

export const responsibilityInput = z.object({
  legalEntityId: Id.schema,
  family: familyCode,
  from: LocalDate.schema,
  holder,
  reason: z.string().trim().max(500).nullish(),
});

const evidence = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('document'), documentId: Id.schema, label: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal('link'), url: z.string().trim().url().max(2000), label: z.string().trim().min(1).max(200) }),
  z.object({ kind: z.literal('note') }),
]);

export const markInput = z.object({
  legalEntityId: Id.schema,
  family: familyCode,
  key: z.string().min(1).max(300),
  due: LocalDate.schema,
  completion: z.enum(MARK_COMPLETIONS),
  evidence: evidence.nullish(),
  note: z.string().trim().max(2000).nullish(),
});

export const unmarkInput = z.object({ markId: Id.schema, reason: z.string().trim().min(1).max(500) });
