/**
 * Custom Field definitions: an Organization defines a field on an Extensible Entity with a key, a
 * type, a Data Class, labels and whether it is effective-dated; it may later relabel the field and
 * add or retire options, and archive it. Nothing about a field that typed or classified its values
 * ever changes, and nothing is deleted: an archived field keeps its values, readable as before, and
 * takes no new ones.
 */
import { and, asc, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { catalogKind, catalogKinds } from '../catalog';
import { DATA_CLASSES, type DataClass } from '../../db/schema/columns';
import { HuvelaError } from '../errors';
import { type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import type { Instant } from '../time';
import { type DefinitionRefusal, type Labels, type OptionDefinition, changeOptions, checkDefinition, normalizeLabels } from './domain/definition';
import { type CustomFieldEntity, customFieldEntities, customFieldEntity } from './entities';
import { CUSTOM_FIELD_TYPES, type CustomFieldType, customField } from './schema';

export const customFieldKind = defineSubjectKind('custom_field');

export type FieldRow = typeof customField.$inferSelect;

/** A field as screens and callers see it. */
export interface CustomFieldView {
  readonly id: Id;
  readonly entity: string;
  readonly key: string;
  readonly type: CustomFieldType;
  readonly dataClass: DataClass;
  readonly labels: Labels;
  readonly effectiveDated: boolean;
  readonly options: readonly OptionDefinition[];
  readonly catalogKind: string | null;
  readonly archived: boolean;
  readonly archivedAt: Instant | null;
  readonly version: number;
}

export interface CustomFieldEntityView {
  readonly key: string;
  readonly labelKey: string;
  readonly example: boolean;
  readonly fields: readonly CustomFieldView[];
}

/** The Custom Fields page: every entity with its fields, and the choices a new field offers. */
export interface CustomFieldsView {
  readonly defaultLocale: string | null;
  readonly types: readonly CustomFieldType[];
  readonly dataClasses: readonly DataClass[];
  readonly catalogKinds: readonly { readonly key: string; readonly labelKey: string }[];
  readonly entities: readonly CustomFieldEntityView[];
}

export function fieldView(row: FieldRow): CustomFieldView {
  return {
    id: row.id,
    entity: row.entity,
    key: row.key,
    type: row.type,
    dataClass: row.dataClass,
    labels: row.labels,
    effectiveDated: row.effectiveDated,
    options: row.options,
    catalogKind: row.catalogKind,
    archived: row.archivedAt !== null,
    archivedAt: row.archivedAt,
    version: row.version,
  };
}

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.custom_fields.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `custom-fields: ${rule}`,
    details: field ? { issues: [{ path: [field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

const FIELD_OF_REFUSAL: Record<DefinitionRefusal, string> = {
  invalid_key: 'key',
  label_required: 'labels',
  label_locale: 'labels',
  label_length: 'labels',
  options_required: 'options',
  options_not_allowed: 'options',
  invalid_option_code: 'options',
  duplicate_option: 'options',
  too_many_options: 'options',
  option_removed: 'options',
  catalog_kind_required: 'catalogKind',
  catalog_kind_not_allowed: 'catalogKind',
};

const refuseDefinition = (rule: DefinitionRefusal) => refuse(rule === 'option_removed' ? 'domain_rule_violated' : 'invalid_input', rule, FIELD_OF_REFUSAL[rule]);

/** The fields of an entity, archived ones included, by key. */
export async function fieldsOf(ctx: OperationContext, entity: string): Promise<FieldRow[]> {
  return ctx.tx.select().from(customField)
    .where(and(eq(customField.organizationId, ctx.organization.id), eq(customField.entity, entity)))
    .orderBy(asc(customField.key));
}

/** One field of an entity by key, or `not_found`. */
export async function fieldByKey(ctx: OperationContext, entity: string, key: string): Promise<FieldRow> {
  const [row] = await ctx.tx.select().from(customField)
    .where(and(eq(customField.organizationId, ctx.organization.id), eq(customField.entity, entity), eq(customField.key, key)));
  if (!row) throw new HuvelaError('not_found', { i18nKey: 'huvela.custom_fields.errors.unknown_field', params: { field: key }, message: `custom-fields: no field ${key} on ${entity}` });
  return row;
}

async function fieldById(ctx: OperationContext, id: Id): Promise<FieldRow> {
  const [row] = await ctx.tx.select().from(customField)
    .where(and(eq(customField.organizationId, ctx.organization.id), eq(customField.id, id)))
    .for('update');
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'custom_field' }, message: 'custom-fields: no field' });
  return row;
}

const entityView = (entity: CustomFieldEntity, rows: readonly FieldRow[]): CustomFieldEntityView => ({
  key: entity.key,
  labelKey: entity.labelKey,
  example: entity.example,
  fields: rows.map(fieldView),
});

/** Every Extensible Entity with its fields, archived ones last, and the choices a new field offers. */
export const listCustomFields = defineQuery('custom-fields.fields', async (ctx, _input: Record<string, never>): Promise<CustomFieldsView> => {
  const entities: CustomFieldEntityView[] = [];
  for (const entity of customFieldEntities()) {
    const rows = await fieldsOf(ctx, entity.key);
    entities.push(entityView(entity, [...rows.filter(row => row.archivedAt === null), ...rows.filter(row => row.archivedAt !== null)]));
  }
  return {
    defaultLocale: ctx.organization.locales[0] ?? null,
    types: CUSTOM_FIELD_TYPES,
    dataClasses: DATA_CLASSES,
    catalogKinds: catalogKinds().map(kind => ({ key: kind.key, labelKey: kind.labelKey })),
    entities,
  };
});

/** An option as a form sends it; a new option is active unless it says otherwise. */
export interface OptionInput {
  readonly code: string;
  readonly labels: Labels;
  readonly active?: boolean;
}

const withActive = (options: readonly OptionInput[]): OptionDefinition[] => options.map(option => ({ code: option.code, labels: option.labels, active: option.active ?? true }));

export interface CustomFieldInput {
  readonly entity: string;
  readonly key: string;
  readonly type: CustomFieldType;
  readonly dataClass: DataClass;
  readonly labels: Labels;
  readonly effectiveDated: boolean;
  /** The choices of an option or multi-option field. */
  readonly options?: readonly OptionInput[] | null;
  /** The Catalog Kind of a catalog reference. */
  readonly catalogKind?: string | null;
}

/** Defines a Custom Field on an Extensible Entity. Its key, type, Data Class and effective dating never change. */
export const createCustomField = defineCommand('custom-fields.createField', async (ctx, input: CustomFieldInput): Promise<CustomFieldView> => {
  const entity = customFieldEntity(input.entity);
  const checked = checkDefinition({
    key: input.key,
    type: input.type,
    labels: input.labels,
    options: withActive(input.options ?? []),
    catalogKind: input.catalogKind ?? null,
  });
  if ('refused' in checked) throw refuseDefinition(checked.refused);
  const definition = checked.definition;
  if (definition.catalogKind) catalogKind(definition.catalogKind);
  const [taken] = await ctx.tx.select({ id: customField.id }).from(customField)
    .where(and(eq(customField.organizationId, ctx.organization.id), eq(customField.entity, entity.key), eq(customField.key, definition.key)));
  if (taken) throw refuse('domain_rule_violated', 'key_taken', 'key', { key: definition.key });
  const [row] = await ctx.tx.insert(customField).values({
    organizationId: ctx.organization.id,
    entity: entity.key,
    key: definition.key,
    type: definition.type,
    dataClass: input.dataClass,
    labels: definition.labels,
    effectiveDated: input.effectiveDated,
    options: [...definition.options],
    catalogKind: definition.catalogKind,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'custom-fields.field.created',
    subject: { kind: customFieldKind, id: row!.id },
    changes: [{
      table: customField,
      id: row!.id,
      fields: [
        { column: customField.entity, to: entity.key },
        { column: customField.key, to: definition.key },
        { column: customField.type, to: definition.type },
        { column: customField.dataClass, to: input.dataClass },
        { column: customField.effectiveDated, to: input.effectiveDated },
        customField.labels,
      ],
    }],
  });
  return fieldView(row!);
});

/**
 * Relabels a field and, for an option type, adds, relabels, retires or brings back options (send
 * its `version`). No option is ever removed: old values carry its code.
 */
export const changeCustomField = defineCommand('custom-fields.changeField', async (ctx, input: { id: Id; labels: Labels; options?: readonly OptionInput[] | null }): Promise<CustomFieldView> => {
  const row = await fieldById(ctx, input.id);
  ctx.expectVersion(row.version);
  const labels = normalizeLabels(input.labels);
  if ('refused' in labels) throw refuseDefinition(labels.refused);
  const options = changeOptions(row.type, row.options, input.options ? withActive(input.options) : row.options);
  if ('refused' in options) throw refuseDefinition(options.refused);
  const [updated] = await ctx.tx.update(customField)
    .set({ labels: { ...labels.labels }, options: options.options, version: sql`${customField.version} + 1` })
    .where(eq(customField.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'custom-fields.field.changed',
    subject: { kind: customFieldKind, id: row.id },
    changes: [{ table: customField, id: row.id, fields: [customField.labels, customField.options] }],
  });
  return fieldView(updated!);
});

/** Archives a field (send its `version`): it takes no new values and keeps the ones it has. */
export const archiveCustomField = defineCommand('custom-fields.archiveField', async (ctx, input: { id: Id }): Promise<CustomFieldView> => {
  const row = await fieldById(ctx, input.id);
  ctx.expectVersion(row.version);
  if (row.archivedAt !== null) throw refuse('domain_rule_violated', 'field_archived', null, { field: row.key });
  const [updated] = await ctx.tx.update(customField)
    .set({ archivedAt: ctx.clock.now(), version: sql`${customField.version} + 1` })
    .where(eq(customField.id, row.id))
    .returning();
  await recordAuditEvent(ctx, {
    action: 'custom-fields.field.archived',
    subject: { kind: customFieldKind, id: row.id },
    changes: [{ table: customField, id: row.id, fields: [customField.archivedAt] }],
  });
  return fieldView(updated!);
});
