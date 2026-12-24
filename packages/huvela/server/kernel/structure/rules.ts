/**
 * The checks every structure command shares: identifiers through the Country Pack, pack data through
 * the pack's port, the typed errors and the field differences a change or a plan reports. Internal to
 * the module.
 */
import {
  type CountryHolder, type IdentifierUse, capability, identifierKinds, portFor, validateIdentifier,
} from '../country';
import { HuvelaError } from '../errors';
import type { LocalDate } from '../time';
import { type PackDataRecord, employerAttributesPort } from './ports';
import type { PackData } from './schema';

/** A typed refusal that names the input field, so a form marks it. */
export function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: readonly string[] | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = rule.startsWith('huvela.') ? rule : `huvela.structure.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `structure: ${rule}`,
    details: field ? { issues: [{ path: [...field], code: rule, message: i18nKey }] } : { rule },
  });
}

export function notFound(subject: 'legal_entity' | 'establishment' | 'work_location' | 'employment_relationship'): HuvelaError {
  return new HuvelaError('not_found', { params: { subject }, message: `structure: no ${subject}` });
}

export interface CheckedIdentifier {
  readonly kind: string;
  readonly value: string;
}

/**
 * A tax or registration identifier checked by the country's pack for one use. Without a kind, the
 * country's first kind for that use is taken (`cnpj` in Brazil, `tax_id` elsewhere).
 */
export function checkIdentifier(holder: CountryHolder, use: IdentifierUse, kind: string | null | undefined, raw: string, field: string): CheckedIdentifier {
  const kinds = identifierKinds(holder, use);
  const chosen = kind ?? kinds[0]?.code;
  if (!chosen || !kinds.some(item => item.code === chosen)) {
    throw refuse('invalid_input', 'huvela.country.identifiers.invalid.unknown_kind', [`${field}Kind`]);
  }
  const result = validateIdentifier(holder, chosen, raw);
  if (!result.valid) throw refuse('invalid_input', `huvela.country.identifiers.invalid.${result.reason}`, [field]);
  return { kind: chosen, value: result.value };
}

/** How an identifier is shown: as its pack formats it. */
export function formatIdentifier(holder: CountryHolder, kind: string, value: string): string {
  const result = validateIdentifier(holder, kind, value);
  return result.valid ? result.formatted : value;
}

/** The identifier kinds a form offers for one use in a country. */
export function identifierChoices(holder: CountryHolder, use: IdentifierUse): readonly { code: string; labelKey: string }[] {
  return identifierKinds(holder, use).map(kind => ({ code: kind.code, labelKey: kind.labelKey }));
}

/**
 * Pack data validated by the pack serving the country. Where no pack implements the port, only
 * empty pack data is accepted.
 */
export function checkPackData(holder: CountryHolder, record: PackDataRecord, data: PackData | null | undefined, on: LocalDate): PackData {
  const value = data ?? {};
  if (capability(holder, employerAttributesPort, on).level === 'unsupported') {
    if (Object.keys(value).length > 0) throw refuse('invalid_input', 'pack_data_unsupported', ['packData']);
    return {};
  }
  const result = portFor(holder, employerAttributesPort, on).validate(record, value);
  if (!result.valid) {
    const issue = result.issues[0];
    throw refuse('invalid_input', issue?.i18nKey ?? 'pack_data_invalid', ['packData', ...(issue?.path ?? [])]);
  }
  return result.value;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The keys whose values differ between what is stored and what is asked, in the order given. */
export function differences<T extends object, K extends keyof T & string>(current: T, next: Partial<T>, keys: readonly K[]): K[] {
  return keys.filter(key => key in next && next[key] !== undefined && !same(current[key], next[key]));
}

/** Trims a name; an empty one is refused. */
export function requiredText(value: string, field: string): string {
  const text = value.trim();
  if (text.length === 0) throw refuse('invalid_input', 'required', [field]);
  return text;
}

/** Trims an optional text; empty becomes `null`. */
export function optionalText(value: string | null | undefined): string | null {
  const text = value?.trim() ?? '';
  return text.length === 0 ? null : text;
}

/** An ISO 4217 code, uppercased. */
export function currencyCode(value: string): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) throw refuse('invalid_input', 'currency', ['currency']);
  return code;
}

/** An ISO 3166-1 alpha-2 code, uppercased. */
export function countryCode(value: string, field = 'country'): string {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(code)) throw refuse('invalid_input', 'country', [field]);
  return code;
}
