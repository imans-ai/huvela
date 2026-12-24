/**
 * Custom Field values: typed, classified by their field, effective-dated through the Timeline
 * module when the field is, and read only through the access module, so a value is subject to the
 * same rules as any other field: it is removed from reads, filters and exports for an actor whose
 * rule lacks its field's Data Class, and its reads are logged like any other.
 */
import { type SQL, and, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { authorize, readWithAccess } from '../access';
import { catalogItems } from '../catalog';
import type { DataClass } from '../../db/schema/columns';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind, newId } from '../ids';
import { people } from '../people-port';
import { LocalDate, TimeZone, today } from '../time';
import { defineTimeline } from '../timeline';
import { type FieldValue, type StoredValue, decodeFieldValue, encodeFieldValue, parseFieldValue } from './domain/values';
import { type CustomFieldEntity, type RecordAnchors, customFieldEntity } from './entities';
import { type CustomFieldView, type FieldRow, fieldByKey, fieldView, fieldsOf, refuse } from './fields';
import { customField, customFieldValue } from './schema';

export const customFieldValueKind = defineSubjectKind('custom_field_value');

/** A value that is not effective-dated holds from here: one row, overwritten by each Change. */
const UNDATED_FROM = LocalDate.parse('1900-01-01');

async function anchorsOfSlot(ctx: OperationContext, subjectId: Id) {
  const [row] = await ctx.tx.select({
    personId: customFieldValue.personId,
    employmentRelationshipId: customFieldValue.employmentRelationshipId,
    legalEntityId: customFieldValue.legalEntityId,
  }).from(customFieldValue)
    .where(and(eq(customFieldValue.organizationId, ctx.organization.id), eq(customFieldValue.subjectId, subjectId)))
    .limit(1);
  return {
    ...(row?.personId ? { personId: row.personId } : {}),
    ...(row?.employmentRelationshipId ? { employmentRelationshipId: row.employmentRelationshipId } : {}),
    ...(row?.legalEntityId ? { legalEntityId: row.legalEntityId } : {}),
  };
}

/** The values of one field of one record over time. Its audit actions are `custom-fields.value.changed` and `.corrected`. */
const valueTimeline = defineTimeline({
  name: 'custom-fields.value',
  table: customFieldValue,
  subject: customFieldValueKind,
  anchors: anchorsOfSlot,
});

const VALUE_KEYS = ['valueText', 'valueNumber', 'valueDate', 'valueBoolean', 'valueCode', 'valueCodes', 'valuePersonId'] as const;

/** One value as read: what it is and the dates it holds between (`to` excluded; `null`: no end). */
export interface CustomFieldValueEntry {
  readonly value: FieldValue;
  readonly from: LocalDate | null;
  readonly to: LocalDate | null;
  /** How to show a reference: a Person's everyday name, or a Catalog item's labels. */
  readonly display?: { readonly name?: string; readonly labelKey?: string | null; readonly labels?: Readonly<Record<string, string>> };
}

/** The values of one record, keyed by field key; a field whose value the reader may not see is absent and named in `hidden`. */
export interface CustomFieldRecordValues {
  readonly recordId: Id;
  readonly values: Readonly<Record<string, CustomFieldValueEntry>>;
  readonly hidden: readonly string[];
}

export interface CustomFieldValuesView {
  readonly entity: string;
  readonly on: LocalDate;
  readonly defaultLocale: string | null;
  /** The capabilities that read and change the entity's data, so a screen can offer editing. */
  readonly capabilities: CustomFieldEntity['capabilities'];
  /** Every field of the entity, archived ones included (their values stay readable). */
  readonly fields: readonly CustomFieldView[];
  readonly records: readonly CustomFieldRecordValues[];
  /** For an export: fields left out because no Grant of the reader covers their Data Class. */
  readonly omitted: readonly string[];
}

const utcToday = (ctx: OperationContext) => today(ctx.clock, TimeZone.utc);

const subjectColumns = {
  person: customFieldValue.personId,
  relationship: customFieldValue.employmentRelationshipId,
  legalEntity: customFieldValue.legalEntityId,
};

interface ReadRow extends Partial<StoredValue> {
  readonly id: Id;
  readonly fieldId: Id;
  readonly recordId: Id;
  readonly legalEntityId: Id | null;
  readonly validFrom: LocalDate;
  readonly validTo: LocalDate | null;
}

/** Rows believed now and in force on `on`. */
const inForceOn = (on: LocalDate) => and(
  isNull(customFieldValue.supersededAt),
  lte(customFieldValue.validFrom, on),
  or(isNull(customFieldValue.validTo), gt(customFieldValue.validTo, on)),
);

/**
 * Reads the values of some fields through the access module, one read per Data Class so that each
 * value is projected by its field's class. For an export, a class no Grant covers is left out.
 */
async function readValues(
  ctx: OperationContext,
  input: { entity: CustomFieldEntity; fields: readonly FieldRow[]; recordIds: readonly Id[]; on: LocalDate; purpose: 'read' | 'export'; extra?: SQL },
): Promise<{ rows: { field: FieldRow; row: ReadRow; hidden: boolean }[]; omitted: string[] }> {
  const byClass = new Map<DataClass, FieldRow[]>();
  for (const field of input.fields) byClass.set(field.dataClass, [...(byClass.get(field.dataClass) ?? []), field]);
  const rows: { field: FieldRow; row: ReadRow; hidden: boolean }[] = [];
  const omitted: string[] = [];
  if (input.recordIds.length === 0) return { rows, omitted };
  for (const [dataClass, fields] of byClass) {
    const byId = new Map(fields.map(field => [field.id, field]));
    try {
      const read = await readWithAccess<ReadRow>(ctx, {
        capability: input.purpose === 'export' ? input.entity.capabilities.export : input.entity.capabilities.read,
        subjectKind: customFieldValueKind,
        subject: subjectColumns,
        tables: customFieldValue,
        fields: Object.fromEntries(VALUE_KEYS.map(key => [key, [dataClass]])),
        purpose: input.purpose,
        describe: { entity: input.entity.key, fields: fields.map(field => field.key) },
        query: ({ where, select }) => ctx.tx.select({
          id: customFieldValue.id,
          fieldId: customFieldValue.fieldId,
          recordId: customFieldValue.recordId,
          legalEntityId: customFieldValue.legalEntityId,
          validFrom: customFieldValue.validFrom,
          validTo: customFieldValue.validTo,
          valueText: customFieldValue.valueText,
          valueNumber: customFieldValue.valueNumber,
          valueDate: customFieldValue.valueDate,
          valueBoolean: customFieldValue.valueBoolean,
          valueCode: customFieldValue.valueCode,
          valueCodes: customFieldValue.valueCodes,
          valuePersonId: customFieldValue.valuePersonId,
          ...select,
        }).from(customFieldValue).where(and(
          eq(customFieldValue.organizationId, ctx.organization.id),
          eq(customFieldValue.entity, input.entity.key),
          inArray(customFieldValue.recordId, [...input.recordIds]),
          inArray(customFieldValue.fieldId, [...byId.keys()]),
          inForceOn(input.on),
          input.extra,
          where,
        )) as unknown as Promise<ReadRow[]>,
      });
      for (const row of read) {
        const field = byId.get(row.fieldId!)!;
        rows.push({ field, row: row as unknown as ReadRow, hidden: row.accessHidden.length > 0 });
      }
    }
    catch (error) {
      if (input.purpose === 'export' && error instanceof HuvelaError && error.code === 'no_access') {
        omitted.push(...fields.map(field => field.key));
        continue;
      }
      throw error;
    }
  }
  return { rows, omitted };
}

export interface ValuesInput {
  readonly entity: string;
  readonly recordIds: readonly Id[];
  /** Default: today (UTC). */
  readonly on?: LocalDate | null;
  /** `export`: read under the entity's export capability; a field whose class no Grant covers is left out. */
  readonly purpose?: 'read' | 'export';
}

/**
 * The Custom Field values of records of an entity on a date, through the access module: a record
 * outside the reader's population returns nothing, and a value of a class the reader's rule lacks is
 * left out (named in `hidden`). An archived field's values are returned like any other.
 */
export const customFieldValues = defineQuery('custom-fields.values', async (ctx, input: ValuesInput): Promise<CustomFieldValuesView> => {
  const entity = customFieldEntity(input.entity);
  const on = input.on ?? utcToday(ctx);
  const fields = await fieldsOf(ctx, entity.key);
  const recordIds = [...new Set(input.recordIds)];
  const { rows, omitted } = await readValues(ctx, { entity, fields, recordIds, on, purpose: input.purpose ?? 'read' });
  const byRecord = new Map<Id, { values: Record<string, CustomFieldValueEntry>; hidden: string[] }>();
  const personIds = [...new Set(rows.filter(({ field, hidden }) => !hidden && field.type === 'person').map(({ row }) => row.valuePersonId).filter((id): id is Id => Boolean(id)))];
  const names = personIds.length > 0 ? await people(ctx).displayNames(ctx, { personIds, purpose: 'everyday' }) : new Map<Id, string>();
  const offered = new Map<string, Awaited<ReturnType<typeof catalogItems>>>();
  async function displayOf(field: FieldRow, value: FieldValue, legalEntityId: Id | null): Promise<Pick<CustomFieldValueEntry, 'display'>> {
    if (field.type === 'person') {
      const name = names.get(value as Id);
      return name ? { display: { name } } : {};
    }
    if (field.type !== 'catalog') return {};
    const key = `${field.catalogKind}|${legalEntityId ?? ''}`;
    if (!offered.has(key)) offered.set(key, await catalogItems(ctx, { kind: field.catalogKind!, on, legalEntityId }));
    const item = offered.get(key)!.items.find(entry => entry.code === value);
    return item ? { display: { labelKey: item.labelKey, labels: item.labels } } : {};
  }
  for (const { field, row, hidden } of rows) {
    const record = byRecord.get(row.recordId) ?? { values: {}, hidden: [] };
    byRecord.set(row.recordId, record);
    if (hidden) {
      record.hidden.push(field.key);
      continue;
    }
    const value = decodeFieldValue(field.type, row);
    if (value === null) continue;
    record.values[field.key] = { value, from: field.effectiveDated ? row.validFrom : null, to: row.validTo, ...await displayOf(field, value, row.legalEntityId ?? null) };
  }
  return {
    entity: entity.key,
    on,
    defaultLocale: ctx.organization.locales[0] ?? null,
    capabilities: entity.capabilities,
    fields: fields.map(fieldView),
    records: [...byRecord.entries()].map(([recordId, record]) => ({ recordId, values: record.values, hidden: record.hidden })),
    omitted,
  };
});

/** The comparison of a filter on one field, by type, against the stored columns. */
function matches(field: FieldRow, value: FieldValue): SQL {
  const stored = encodeFieldValue(field.type, value);
  switch (field.type) {
    case 'text':
      return sql`lower(${customFieldValue.valueText}) = lower(${stored.valueText})`;
    case 'number':
      return sql`${customFieldValue.valueNumber} = ${stored.valueNumber}::numeric`;
    case 'date':
      return eq(customFieldValue.valueDate, stored.valueDate!);
    case 'boolean':
      return eq(customFieldValue.valueBoolean, stored.valueBoolean!);
    case 'option':
    case 'catalog':
      return eq(customFieldValue.valueCode, stored.valueCode!);
    case 'multi_option':
      return sql`${customFieldValue.valueCodes} @> ${JSON.stringify(stored.valueCodes)}::jsonb`;
    case 'person':
      return eq(customFieldValue.valuePersonId, stored.valuePersonId!);
  }
}

export interface FilterInput {
  readonly entity: string;
  readonly field: string;
  /** The value to match (a multi-option field matches records holding every code given). */
  readonly equals: unknown;
  /** The column of the area's query holding the record id. */
  readonly column: AnyPgColumn;
  readonly on?: LocalDate | null;
}

/**
 * A condition for an area's list query: records whose value of the field equals the one given on
 * the date. It is built from the values the reader may see, through the access module, so a field
 * of a class the reader's rule lacks matches nothing for that record.
 */
export const customFieldFilter = defineQuery('custom-fields.filter', async (ctx, input: FilterInput): Promise<SQL> => {
  const entity = customFieldEntity(input.entity);
  const field = await fieldByKey(ctx, entity.key, input.field);
  const parsed = parseFieldValue({ type: field.type, activeOptions: field.options.map(option => option.code) }, input.equals);
  if ('refused' in parsed) throw refuse('invalid_input', parsed.refused, 'equals');
  if (parsed.value === null) throw refuse('invalid_input', 'filter_value_required', 'equals');
  const on = input.on ?? utcToday(ctx);
  const recordIds = await ctx.tx.selectDistinct({ recordId: customFieldValue.recordId }).from(customFieldValue).where(and(
    eq(customFieldValue.organizationId, ctx.organization.id),
    eq(customFieldValue.fieldId, field.id),
    inForceOn(on),
    matches(field, parsed.value),
  ));
  const { rows } = await readValues(ctx, {
    entity,
    fields: [field],
    recordIds: recordIds.map(row => row.recordId),
    on,
    purpose: 'read',
    extra: matches(field, parsed.value),
  });
  const visible = [...new Set(rows.filter(row => !row.hidden).map(row => row.row.recordId))];
  return visible.length === 0 ? sql`false` : inArray(input.column, visible);
});

// ---------------------------------------------------------------------------------------------
// Writing

/** The Timeline of one field of one record: found, or started, while holding a lock on the pair. */
async function slotOf(ctx: OperationContext, fieldId: Id, recordId: Id): Promise<Id> {
  await ctx.tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`huvela.custom-fields:${ctx.organization.id}:${fieldId}:${recordId}`}, 0))`);
  const [row] = await ctx.tx.select({ subjectId: customFieldValue.subjectId }).from(customFieldValue)
    .where(and(eq(customFieldValue.organizationId, ctx.organization.id), eq(customFieldValue.fieldId, fieldId), eq(customFieldValue.recordId, recordId)))
    .limit(1);
  return row?.subjectId ?? newId();
}

/** A value typed for its field; references checked against the people port and the Catalog on the date. */
async function typedValue(ctx: OperationContext, field: FieldRow, anchors: RecordAnchors, raw: unknown, on: LocalDate): Promise<FieldValue | null> {
  const parsed = parseFieldValue({ type: field.type, activeOptions: field.options.filter(option => option.active).map(option => option.code) }, raw);
  if ('refused' in parsed) throw refuse('invalid_input', parsed.refused, 'value');
  const value = parsed.value;
  if (value === null) return null;
  if (field.type === 'person') {
    const names = await people(ctx).displayNames(ctx, { personIds: [value as Id], purpose: 'everyday' });
    if (!names.has(value as Id)) throw refuse('invalid_input', 'value_person', 'value');
  }
  if (field.type === 'catalog') {
    const offered = await catalogItems(ctx, { kind: field.catalogKind!, on, legalEntityId: anchors.legalEntityId });
    if (!offered.items.some(item => item.code === value)) throw refuse('invalid_input', 'value_catalog', 'value');
  }
  return value;
}

export interface SetValueInput {
  readonly entity: string;
  readonly recordId: Id;
  /** The field's key. */
  readonly field: string;
  /** The value in its wire form; `null` or empty clears it. */
  readonly value: unknown;
  /** For an effective-dated field: the day the value takes effect (default today, UTC). */
  readonly from?: LocalDate | null;
  /** For an effective-dated field: a Correction of what was recorded from `from`, with its reason. */
  readonly correction?: boolean;
  readonly reason?: string | null;
}

/** Writes a value whose field, record and anchors are known; the caller decided access. */
export async function writeValue(ctx: CommandContext, input: { field: FieldRow; recordId: Id; anchors: RecordAnchors; value: unknown; from?: LocalDate | null; correction?: boolean; reason?: string | null }): Promise<CustomFieldValueEntry | null> {
  const { field, anchors } = input;
  if (field.archivedAt !== null) throw refuse('domain_rule_violated', 'field_archived', 'field', { field: field.key });
  if (!field.effectiveDated && (input.correction || input.from)) throw refuse('invalid_input', 'not_effective_dated', 'from', { field: field.key });
  const reason = input.reason?.trim() || undefined;
  if (input.correction && !reason) throw refuse('invalid_input', 'reason_required', 'reason');
  const from = field.effectiveDated ? input.from ?? utcToday(ctx) : UNDATED_FROM;
  const value = await typedValue(ctx, field, anchors, input.value, field.effectiveDated ? from : utcToday(ctx));
  const subjectId = await slotOf(ctx, field.id, input.recordId);
  const stored = encodeFieldValue(field.type, value);
  const row = {
    fieldId: field.id,
    entity: field.entity,
    recordId: input.recordId,
    personId: anchors.personId,
    employmentRelationshipId: anchors.relationshipId,
    legalEntityId: anchors.legalEntityId,
    ...stored,
    valueCodes: stored.valueCodes ? [...stored.valueCodes] : null,
  };
  const written = input.correction
    ? await valueTimeline.correct(ctx, { subjectId, from, value: row, reason: reason! })
    : await valueTimeline.change(ctx, { subjectId, from, value: row, reason });
  return value === null ? null : { value, from: field.effectiveDated ? written.from : null, to: written.to };
}

/**
 * Sets the value of a field on a record, after the access module allowed a write of the field's
 * Data Class about the record's subject under the entity's write capability. An effective-dated
 * field records a Change from `from` (or a Correction with its reason); another field overwrites
 * its one value, keeping the old one as history. An archived field takes no value.
 */
export const setCustomFieldValue = defineCommand('custom-fields.setValue', async (ctx, input: SetValueInput): Promise<{ readonly field: string; readonly value: CustomFieldValueEntry | null }> => {
  const entity = customFieldEntity(input.entity);
  const field = await fieldByKey(ctx, entity.key, input.field);
  const anchors = await entity.anchors(ctx, input.recordId);
  if (!anchors) throw new HuvelaError('not_found', { params: { subject: entity.key }, message: `custom-fields: no record ${input.recordId} of ${entity.key}` });
  await authorize(ctx, {
    capability: entity.capabilities.write,
    subject: { personId: anchors.personId, relationshipId: anchors.relationshipId, legalEntityId: anchors.legalEntityId },
    classes: [field.dataClass],
  });
  const value = await writeValue(ctx, { field, recordId: input.recordId, anchors, value: input.value, from: input.from, correction: input.correction, reason: input.reason });
  return { field: field.key, value };
});

/** For the Processing Registry: what Huvela holds about a Person in Custom Field values, as believed now. */
export async function exportValuesOf(ctx: OperationContext, personId: Id): Promise<unknown> {
  const rows = await ctx.tx.select().from(customFieldValue)
    .where(and(eq(customFieldValue.organizationId, ctx.organization.id), eq(customFieldValue.personId, personId), isNull(customFieldValue.supersededAt)));
  const fields = new Map<Id, FieldRow>();
  const out = [];
  for (const row of rows) {
    if (!fields.has(row.fieldId)) {
      const [field] = await ctx.tx.select().from(customField)
        .where(and(eq(customField.organizationId, ctx.organization.id), eq(customField.id, row.fieldId)));
      if (field) fields.set(row.fieldId, field);
    }
    const field = fields.get(row.fieldId);
    if (!field) continue;
    out.push({ entity: row.entity, recordId: row.recordId, field: field.key, dataClass: field.dataClass, value: decodeFieldValue(field.type, row), from: row.validFrom, to: row.validTo });
  }
  return out;
}
