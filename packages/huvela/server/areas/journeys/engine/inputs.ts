/**
 * The shapes the engine routes accept, as zod schemas (the screens mirror them in their forms).
 * Shape only: the entry point checks every rule (a template's draft is kept as written and checked
 * when it is published).
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { relationshipPredicatesSchema } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { DUE_UNITS, ITEM_CLASSES, JOURNEY_KINDS, MAX_ITEMS, MAX_PHASES, WAIVER_CLASSES } from './domain/model';

const key = z.string().trim().min(1).max(80);
const text = (max: number) => z.string().trim().max(max);
const kind = z.enum(JOURNEY_KINDS);

export const owner = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('role'), role: key }),
  z.object({ kind: z.literal('line_manager'), level: z.number().int() }),
  z.object({ kind: z.literal('unit_head') }),
  z.object({ kind: z.literal('profile_holders'), profile: key }),
]);

export const due = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('reference'), reference: key, offset: z.number().int(), unit: z.enum(DUE_UNITS), direction: z.enum(['before', 'after']) }),
  z.object({ kind: z.literal('after_item'), item: key, offset: z.number().int(), unit: z.enum(DUE_UNITS) }),
]);

const completion = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('confirmation') }),
  z.object({ kind: z.literal('document'), documentType: text(80) }),
  z.object({ kind: z.literal('acceptance') }),
  z.object({ kind: z.literal('questionnaire') }),
  z.object({ kind: z.literal('action'), action: key, params: z.record(z.string(), z.union([z.string().max(200), z.number(), z.boolean()])) }),
]);

const phase = z.object({ key, title: text(120), titleKey: z.string().max(200).nullish() });

const item = z.object({
  key,
  title: text(200),
  titleKey: z.string().max(200).nullish(),
  description: text(1000).nullish(),
  phase: key,
  class: z.enum(ITEM_CLASSES),
  required: z.boolean(),
  owner,
  due: due.nullable(),
  dependsOn: z.array(key).max(MAX_ITEMS),
  conditions: relationshipPredicatesSchema,
  completion,
});

export const definition = z.object({
  phases: z.array(phase).max(MAX_PHASES * 2),
  items: z.array(item).max(MAX_ITEMS * 2),
});

export const byId = z.object({ id: Id.schema });
export const templatesQuery = z.object({ kind: kind.optional() });

export const saveDraftInput = z.object({
  templateId: Id.schema.nullish(),
  kind,
  name: text(120),
  selection: relationshipPredicatesSchema,
  definition,
  autoOpen: z.boolean().optional(),
});

export const publishInput = z.object({ templateId: Id.schema });
export const retireInput = z.object({ templateId: Id.schema, reason: text(500) });
export const reorderInput = z.object({ kind, templateIds: z.array(Id.schema).min(1).max(100) });

export const resolveQuery = z.object({
  templateVersionId: Id.schema.optional(),
  templateId: Id.schema.optional(),
  kind: kind.optional(),
  relationshipId: Id.schema,
  date: LocalDate.schema,
});

const referenceDates = z.record(z.string().max(40), LocalDate.schema);

export const openInput = z.object({
  kind,
  relationshipId: Id.schema,
  /** A manual Journey: HR names its own reference (the other triggers come from their owners). */
  trigger: z.object({ kind: z.literal('manual'), ref: text(200).min(1) }),
  referenceDates,
  roles: z.record(key, Id.schema).nullish(),
  templateVersionId: Id.schema.nullish(),
  proposed: z.boolean().optional(),
});

export const journeyInput = z.object({ journeyId: Id.schema });
export const cancelInput = z.object({ journeyId: Id.schema, reason: text(500) });
export const bindRoleInput = z.object({ journeyId: Id.schema, role: key, personId: Id.schema });
export const addTaskInput = z.object({ journeyId: Id.schema, title: text(200), phase: key, owner, due: due.nullish(), reason: text(500) });

export const waiveInput = z.object({
  journeyId: Id.schema,
  itemKey: key,
  reasonClass: z.enum(WAIVER_CLASSES),
  note: text(1000),
  followUpOn: LocalDate.schema.nullish(),
});

export const datePreviewInput = z.object({ journeyId: Id.schema, referenceDates });
export const dateChangeInput = z.object({ journeyId: Id.schema, referenceDates, reason: text(500) });

export const journeysOfQuery = z.object({ personId: Id.schema });
export const boardQuery = z.object({ kind: kind.optional(), legalEntityId: Id.schema.optional() });
export const nothing = z.object({});
export const metricsQuery = z.object({ kind: kind.optional(), from: LocalDate.schema, until: LocalDate.schema });
export const holdingsQuery = z.object({ relationshipId: Id.schema, date: LocalDate.schema });
