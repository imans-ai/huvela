/**
 * The rules of Catalog items, pure: which label a reader sees, which codes an Organization Item may
 * take, labels per data locale, active dates, and whether an Organization Item may be used for a
 * pack that requires an Official Mapping.
 */
import { LocalDate } from '../../time';

/** Where an item comes from: a pack's Statutory Dataset, or the Organization. */
export const CATALOG_SOURCES = ['pack', 'organization'] as const;
export type CatalogSource = (typeof CATALOG_SOURCES)[number];

/** Labels an Organization stored, by data locale (`pt-br`, `en`). */
export type CatalogLabels = Readonly<Record<string, string>>;

/** An Organization Item's code: lowercase letters, digits, `_` and `-`, starting with a letter or digit. */
export const ORGANIZATION_CODE = /^[a-z0-9][a-z0-9_-]{0,63}$/;

const LOCALE = /^[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/;
const MAX_LABEL = 200;

const languageOf = (locale: string) => locale.split('-')[0]!;

/**
 * The label to show from what an Organization stored, or `null` when it stored none: the reader's
 * locale, then the same language in another region, then the Organization's default data locale,
 * then any label (the first locale in alphabetical order, so the choice is stable).
 */
export function resolveLabel(labels: CatalogLabels, locale: string | null, defaultLocale: string | null): string | null {
  const entries = Object.entries(labels).filter(([, text]) => text.trim() !== '');
  if (entries.length === 0) return null;
  const found = new Map(entries.map(([key, text]) => [key.toLowerCase(), text]));
  for (const wanted of [locale, defaultLocale]) {
    if (!wanted) continue;
    const exact = found.get(wanted.toLowerCase());
    if (exact) return exact;
    const sameLanguage = [...found.keys()].sort().find(key => languageOf(key) === languageOf(wanted.toLowerCase()));
    if (sameLanguage) return found.get(sameLanguage)!;
  }
  return found.get([...found.keys()].sort()[0]!)!;
}

/** Why labels were refused, or the labels to store: trimmed, empty ones dropped, locales lowercased. */
export function normalizeLabels(labels: CatalogLabels): { labels: CatalogLabels } | { refused: 'label_required' | 'label_locale' | 'label_length' } {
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

/**
 * Whether an Organization Item may take a code: it must have the shape of an Organization code and
 * must not be the code of any Official Item of the kind (an official code is never reused, whatever
 * label it would carry).
 */
export function checkOrganizationCode(code: string, officialCodes: ReadonlySet<string>): 'invalid_code' | 'official_code' | null {
  if (!ORGANIZATION_CODE.test(code)) return 'invalid_code';
  if (officialCodes.has(code)) return 'official_code';
  return null;
}

/** An item's active dates: from `activeFrom`, until the day before `activeUntil` (null: no end). */
export interface ActiveDates {
  readonly activeFrom: LocalDate;
  readonly activeUntil: LocalDate | null;
}

export const activeOn = (item: ActiveDates, on: LocalDate): boolean =>
  LocalDate.compare(item.activeFrom, on) <= 0 && (item.activeUntil === null || LocalDate.compare(on, item.activeUntil) < 0);

/** An Organization Item's Official Mapping: the pack, the official code and the table version it was made against. */
export interface OfficialMapping {
  readonly pack: string;
  readonly code: string;
  readonly version: string;
}

/**
 * Whether an Organization Item may be used for a Legal Entity served by `pack`: always where the
 * pack requires no mapping; where it does, only when the item maps to an Official Item of that pack
 * that is in the table in force (`officialCodes`).
 */
export function usableFor(
  item: { readonly mapping: OfficialMapping | null },
  pack: { readonly code: string; readonly mappingRequired: boolean; readonly officialCodes: ReadonlySet<string> },
): boolean {
  if (!pack.mappingRequired) return true;
  return item.mapping !== null && item.mapping.pack === pack.code && pack.officialCodes.has(item.mapping.code);
}
