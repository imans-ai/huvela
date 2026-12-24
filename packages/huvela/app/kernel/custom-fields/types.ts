/**
 * The pure part of the custom-fields screens: what the routes under `/api/huvela/ui/custom-fields/`
 * answer (client code never imports server types, ADR 0010), how a value is written for people, and
 * the field and value forms' state and how it becomes route input. No Nuxt or Vue runtime import.
 */
import { z } from 'zod';

export const FIELD_TYPES = ['text', 'number', 'date', 'boolean', 'option', 'multi_option', 'person', 'catalog'] as const;
export type FieldType = (typeof FIELD_TYPES)[number];
export type Labels = Readonly<Record<string, string>>;
export type FieldValue = string | boolean | readonly string[];
/** A Host Permission code, as the session checks it (`huvela.people.manage`). */
export type PermissionCode = `${string}.${string}.${string}`;

export interface FieldOption {
  readonly code: string;
  readonly labels: Labels;
  readonly active: boolean;
}

export interface CustomField {
  readonly id: string;
  readonly entity: string;
  readonly key: string;
  readonly type: FieldType;
  readonly dataClass: string;
  readonly labels: Labels;
  readonly effectiveDated: boolean;
  readonly options: readonly FieldOption[];
  readonly catalogKind: string | null;
  readonly archived: boolean;
  readonly archivedAt: string | null;
  readonly version: number;
}

export interface CustomFieldEntity {
  readonly key: string;
  readonly labelKey: string;
  readonly example: boolean;
  readonly fields: readonly CustomField[];
}

/** `GET /api/huvela/ui/custom-fields/fields`. */
export interface CustomFields {
  readonly defaultLocale: string | null;
  readonly types: readonly FieldType[];
  readonly dataClasses: readonly string[];
  readonly catalogKinds: readonly { readonly key: string; readonly labelKey: string }[];
  readonly entities: readonly CustomFieldEntity[];
}

export interface ValueEntry {
  readonly value: FieldValue;
  readonly from: string | null;
  readonly to: string | null;
  readonly display?: { readonly name?: string; readonly labelKey?: string | null; readonly labels?: Labels };
}

/** `GET /api/huvela/ui/custom-fields/values` for one record. */
export interface CustomFieldValues {
  readonly entity: string;
  readonly on: string;
  readonly defaultLocale: string | null;
  readonly capabilities: { readonly read: PermissionCode; readonly write: PermissionCode; readonly export: PermissionCode };
  readonly fields: readonly CustomField[];
  readonly records: readonly { readonly recordId: string; readonly values: Readonly<Record<string, ValueEntry>>; readonly hidden: readonly string[] }[];
  readonly omitted: readonly string[];
}

const languageOf = (locale: string) => locale.split('-')[0]!;

/** A label in the reader's locale, the same language elsewhere, the Organization's default locale, or any; else the fallback. */
export function labelOf(labels: Labels, locale: string, defaultLocale: string | null, fallback: string): string {
  const found = new Map(Object.entries(labels).filter(([, text]) => text.trim() !== '').map(([key, text]) => [key.toLowerCase(), text]));
  for (const wanted of [locale, defaultLocale]) {
    if (!wanted) continue;
    const exact = found.get(wanted.toLowerCase());
    if (exact) return exact;
    const sameLanguage = [...found.keys()].sort().find(key => languageOf(key) === languageOf(wanted.toLowerCase()));
    if (sameLanguage) return found.get(sameLanguage)!;
  }
  const first = [...found.keys()].sort()[0];
  return first ? found.get(first)! : fallback;
}

/** What a reader sees of one field on one record. */
export type FieldReading
  = | { readonly state: 'value'; readonly entry: ValueEntry }
    | { readonly state: 'hidden' }
    | { readonly state: 'empty' };

export interface FieldRow {
  readonly field: CustomField;
  readonly reading: FieldReading;
}

/**
 * The rows a record shows: every field still in use, and an archived field only while it holds a
 * value the reader sees (it is kept, never offered for editing).
 */
export function fieldRows(view: CustomFieldValues, recordId: string): FieldRow[] {
  const record = view.records.find(item => item.recordId === recordId);
  return view.fields.flatMap((field): FieldRow[] => {
    const entry = record?.values[field.key];
    const reading: FieldReading = entry ? { state: 'value', entry } : record?.hidden.includes(field.key) ? { state: 'hidden' } : { state: 'empty' };
    if (field.archived && reading.state !== 'value') return [];
    return [{ field, reading }];
  });
}

export interface ValueCopy {
  readonly locale: string;
  readonly defaultLocale: string | null;
  readonly translate: (key: string) => string;
  readonly date: (date: string) => string;
}

/** A value written for people, by its field's type. */
export function valueText(field: CustomField, entry: ValueEntry, copy: ValueCopy): string {
  const option = (code: string) => {
    const found = field.options.find(item => item.code === code);
    return found ? labelOf(found.labels, copy.locale, copy.defaultLocale, code) : code;
  };
  const value = entry.value;
  switch (field.type) {
    case 'number':
      return new Intl.NumberFormat(copy.locale, { maximumFractionDigits: 20 }).format(Number(value));
    case 'date':
      return copy.date(String(value));
    case 'boolean':
      return copy.translate(value ? 'huvela.custom_fields.values.yes' : 'huvela.custom_fields.values.no');
    case 'option':
      return option(String(value));
    case 'multi_option':
      return (value as readonly string[]).map(option).join(', ');
    case 'person':
      return entry.display?.name ?? String(value);
    case 'catalog': {
      const labels = entry.display?.labels ?? {};
      const own = labelOf(labels, copy.locale, copy.defaultLocale, '');
      if (own) return own;
      return entry.display?.labelKey ? copy.translate(entry.display.labelKey) : String(value);
    }
    default:
      return String(value);
  }
}

// ---------------------------------------------------------------------------------------------
// The field form

/** The UI locales an Organization writes its labels in. */
export const LABEL_LOCALES = ['pt-br', 'en', 'es'] as const;
type LocaleLabels = Record<(typeof LABEL_LOCALES)[number], string>;

export interface OptionState {
  code: string;
  labels: LocaleLabels;
  active: boolean;
}

export interface FieldState {
  entity: string;
  key: string;
  type: FieldType;
  dataClass: string;
  labels: LocaleLabels;
  effectiveDated: boolean;
  catalogKind: string;
  options: OptionState[];
}

const localeLabels = (labels: Labels | undefined): LocaleLabels => ({ 'pt-br': labels?.['pt-br'] ?? '', 'en': labels?.en ?? '', 'es': labels?.es ?? '' });
const writtenLabels = (labels: LocaleLabels) => Object.fromEntries(Object.entries(labels).filter(([, text]) => text.trim() !== '').map(([locale, text]) => [locale, text.trim()]));

export const takesOptions = (type: FieldType) => type === 'option' || type === 'multi_option';

export function fieldState(entity: string, field: CustomField | null): FieldState {
  return {
    entity: field?.entity ?? entity,
    key: field?.key ?? '',
    type: field?.type ?? 'text',
    dataClass: field?.dataClass ?? 'employment',
    labels: localeLabels(field?.labels),
    effectiveDated: field?.effectiveDated ?? false,
    catalogKind: field?.catalogKind ?? '',
    options: (field?.options ?? []).map(option => ({ code: option.code, labels: localeLabels(option.labels), active: option.active })),
  };
}

export const emptyOption = (): OptionState => ({ code: '', labels: localeLabels(undefined), active: true });

const optionsInput = (state: FieldState) => (takesOptions(state.type)
  ? state.options.map(option => ({ code: option.code.trim(), labels: writtenLabels(option.labels), active: option.active }))
  : []);

/** The route input of a new field. */
export function newFieldInput(state: FieldState) {
  return {
    entity: state.entity,
    key: state.key.trim(),
    type: state.type,
    dataClass: state.dataClass,
    labels: writtenLabels(state.labels),
    effectiveDated: state.effectiveDated,
    options: optionsInput(state),
    catalogKind: state.type === 'catalog' ? state.catalogKind : null,
  };
}

/** The route input of a change: labels and options. */
export const changeFieldInput = (state: FieldState) => ({ labels: writtenLabels(state.labels), options: takesOptions(state.type) ? optionsInput(state) : null });

const labelsSchema = z.object({ 'pt-br': z.string().max(200), 'en': z.string().max(200), 'es': z.string().max(200) });

export const fieldSchema = z.object({
  entity: z.string().min(1, 'required'),
  key: z.string().trim().regex(/^[a-z][a-z0-9_]{0,62}$/, 'key'),
  type: z.enum(FIELD_TYPES),
  dataClass: z.string().min(1, 'required'),
  labels: labelsSchema,
  effectiveDated: z.boolean(),
  catalogKind: z.string(),
  options: z.array(z.object({ code: z.string(), labels: labelsSchema, active: z.boolean() })),
}).superRefine((state, ctx) => {
  if (Object.values(state.labels).every(text => text.trim() === '')) ctx.addIssue({ code: 'custom', path: ['labels'], message: 'required' });
  if (state.type === 'catalog' && state.catalogKind === '') ctx.addIssue({ code: 'custom', path: ['catalogKind'], message: 'required' });
  if (takesOptions(state.type) && !state.options.some(option => option.active && option.code.trim() !== '')) {
    ctx.addIssue({ code: 'custom', path: ['options'], message: 'required' });
  }
});

// ---------------------------------------------------------------------------------------------
// The value form

export interface ValueState {
  /** As typed: text, a number, a date, `true`/`false`, a code or a Person id. */
  value: string;
  /** A multi-option field's codes. */
  codes: string[];
  from: string;
  correction: boolean;
  reason: string;
}

export function valueState(entry: ValueEntry | null): ValueState {
  const value = entry?.value;
  return {
    value: value === undefined || Array.isArray(value) ? '' : String(value),
    codes: Array.isArray(value) ? [...value] : [],
    from: '',
    correction: false,
    reason: '',
  };
}

/** The route input of a value: the typed wire value, the date and the Correction for an effective-dated field. */
export function setValueInput(entity: string, recordId: string, field: CustomField, state: ValueState) {
  let value: FieldValue | null = state.value.trim() === '' ? null : state.value.trim();
  if (field.type === 'boolean') value = state.value === '' ? null : state.value === 'true';
  if (field.type === 'multi_option') value = state.codes.length === 0 ? null : [...state.codes];
  return {
    entity,
    recordId,
    field: field.key,
    value,
    from: field.effectiveDated && state.from !== '' ? state.from : null,
    correction: field.effectiveDated ? state.correction : false,
    reason: state.reason.trim() === '' ? null : state.reason.trim(),
  };
}

export const valueSchema = z.object({
  value: z.string().max(2000),
  codes: z.array(z.string()),
  from: z.string(),
  correction: z.boolean(),
  reason: z.string().max(500),
}).superRefine((state, ctx) => {
  if (state.correction && state.reason.trim() === '') ctx.addIssue({ code: 'custom', path: ['reason'], message: 'required' });
});
