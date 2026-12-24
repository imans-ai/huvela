/**
 * The rules of a Custom Field's definition, pure: its key, its labels per data locale, its options,
 * and what may change once it exists (labels and options added or retired; never its key, type,
 * Data Class or effective dating, since values were typed and classified by them).
 */
import type { FieldType } from './values';

/** A field key: snake_case, starting with a letter. */
export const FIELD_KEY = /^[a-z][a-z0-9_]{0,62}$/;
const OPTION_CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const LOCALE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/;
const MAX_LABEL = 200;
const MAX_OPTIONS = 200;

export type Labels = Readonly<Record<string, string>>;

export interface OptionDefinition {
  readonly code: string;
  readonly labels: Labels;
  readonly active: boolean;
}

export type DefinitionRefusal
  = | 'invalid_key'
    | 'label_required'
    | 'label_locale'
    | 'label_length'
    | 'options_required'
    | 'options_not_allowed'
    | 'invalid_option_code'
    | 'duplicate_option'
    | 'too_many_options'
    | 'catalog_kind_required'
    | 'catalog_kind_not_allowed'
    | 'option_removed';

/** Labels to store: trimmed, empty ones dropped, locales lowercased; at least one. */
export function normalizeLabels(labels: Labels): { labels: Labels } | { refused: 'label_required' | 'label_locale' | 'label_length' } {
  const out: Record<string, string> = {};
  for (const [locale, text] of Object.entries(labels)) {
    const key = locale.trim().toLowerCase();
    const value = text.trim();
    if (value === '') continue;
    if (!LOCALE.test(key)) return { refused: 'label_locale' };
    if (value.length > MAX_LABEL) return { refused: 'label_length' };
    out[key] = value;
  }
  if (Object.keys(out).length === 0) return { refused: 'label_required' };
  return { labels: out };
}

const takesOptions = (type: FieldType) => type === 'option' || type === 'multi_option';

/** Options checked and normalized: codes distinct and well formed, each with a label. */
function checkOptions(options: readonly OptionDefinition[]): { options: OptionDefinition[] } | { refused: DefinitionRefusal } {
  if (options.length > MAX_OPTIONS) return { refused: 'too_many_options' };
  const seen = new Set<string>();
  const out: OptionDefinition[] = [];
  for (const option of options) {
    const code = option.code.trim();
    if (!OPTION_CODE.test(code)) return { refused: 'invalid_option_code' };
    if (seen.has(code)) return { refused: 'duplicate_option' };
    seen.add(code);
    const labels = normalizeLabels(option.labels);
    if ('refused' in labels) return labels;
    out.push({ code, labels: labels.labels, active: option.active });
  }
  return { options: out };
}

export interface NewDefinition {
  readonly key: string;
  readonly type: FieldType;
  readonly labels: Labels;
  readonly options: readonly OptionDefinition[];
  readonly catalogKind: string | null;
}

/** A new field's definition, normalized, or the first rule it breaks. */
export function checkDefinition(input: NewDefinition): { definition: NewDefinition } | { refused: DefinitionRefusal } {
  const key = input.key.trim();
  if (!FIELD_KEY.test(key)) return { refused: 'invalid_key' };
  const labels = normalizeLabels(input.labels);
  if ('refused' in labels) return labels;
  if (takesOptions(input.type) && !input.options.some(option => option.active)) return { refused: 'options_required' };
  if (!takesOptions(input.type) && input.options.length > 0) return { refused: 'options_not_allowed' };
  if (input.type === 'catalog' && !input.catalogKind) return { refused: 'catalog_kind_required' };
  if (input.type !== 'catalog' && input.catalogKind) return { refused: 'catalog_kind_not_allowed' };
  const options = checkOptions(input.options);
  if ('refused' in options) return options;
  return { definition: { key, type: input.type, labels: labels.labels, options: options.options, catalogKind: input.catalogKind } };
}

/**
 * The options after a change: an option may be relabelled, retired or brought back, and new ones
 * added; none may be removed, since old values carry its code.
 */
export function changeOptions(type: FieldType, current: readonly OptionDefinition[], next: readonly OptionDefinition[]): { options: OptionDefinition[] } | { refused: DefinitionRefusal } {
  if (!takesOptions(type)) return next.length > 0 ? { refused: 'options_not_allowed' } : { options: [] };
  const checked = checkOptions(next);
  if ('refused' in checked) return checked;
  const codes = new Set(checked.options.map(option => option.code));
  if (current.some(option => !codes.has(option.code))) return { refused: 'option_removed' };
  if (!checked.options.some(option => option.active)) return { refused: 'options_required' };
  return checked;
}
