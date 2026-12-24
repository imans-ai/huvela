/**
 * The pure part of the catalog screens: what the routes under `/api/huvela/ui/catalog/` answer
 * (client code never imports server types, ADR 0010), how an item's label is chosen, the select
 * options of a kind, and the item form's state and how it becomes route input. No Nuxt or Vue
 * runtime import.
 */
import { z } from 'zod';

export type CatalogSource = 'pack' | 'organization';
export type CatalogLabels = Readonly<Record<string, string>>;

export interface OfficialMapping {
  readonly pack: string;
  readonly code: string;
  readonly version: string;
}

export interface CatalogKindView {
  readonly key: string;
  readonly labelKey: string;
  readonly descriptionKey: string | null;
  readonly example: boolean;
  readonly official: boolean;
}

export interface CatalogItem {
  readonly id: string | null;
  readonly kind: string;
  readonly code: string;
  readonly source: CatalogSource;
  readonly labelKey: string | null;
  readonly labels: CatalogLabels;
  readonly pack: string | null;
  readonly tableVersion: string | null;
  readonly mapping: OfficialMapping | null;
  readonly activeFrom: string | null;
  readonly activeUntil: string | null;
  readonly version: number | null;
}

/** `GET /api/huvela/ui/catalog/items`. */
export interface CatalogItems {
  readonly kind: CatalogKindView;
  readonly on: string;
  readonly defaultLocale: string | null;
  readonly items: readonly CatalogItem[];
}

export interface OfficialTable {
  readonly pack: string;
  readonly packLabelKey: string;
  readonly status: 'found' | 'stale_dataset' | 'unsupported';
  readonly version: string | null;
  readonly coverageUntil: string | null;
  readonly mappingRequired: boolean;
  readonly items: readonly CatalogItem[];
}

export interface OrganizationItem extends CatalogItem {
  readonly id: string;
  readonly version: number;
  readonly active: boolean;
  readonly needsMapping: readonly string[];
}

/** `GET /api/huvela/ui/catalog/kinds/[kind]`. */
export interface CatalogKindDetail {
  readonly kind: CatalogKindView;
  readonly on: string;
  readonly defaultLocale: string | null;
  readonly tables: readonly OfficialTable[];
  readonly items: readonly OrganizationItem[];
}

/** `GET /api/huvela/ui/catalog/kinds`. */
export interface CatalogKinds {
  readonly kinds: readonly (CatalogKindView & { readonly organizationItems: number })[];
}

const languageOf = (locale: string) => locale.split('-')[0]!;

/**
 * The label an Organization stored, or `null`: the reader's locale, then the same language in another
 * region, then the Organization's default data locale, then any (the same one every time). The
 * server applies the same order.
 */
export function resolveLabel(labels: CatalogLabels, locale: string | null, defaultLocale: string | null): string | null {
  const found = new Map(Object.entries(labels).filter(([, text]) => text.trim() !== '').map(([key, text]) => [key.toLowerCase(), text]));
  if (found.size === 0) return null;
  for (const wanted of [locale, defaultLocale]) {
    if (!wanted) continue;
    const exact = found.get(wanted.toLowerCase());
    if (exact) return exact;
    const sameLanguage = [...found.keys()].sort().find(key => languageOf(key) === languageOf(wanted.toLowerCase()));
    if (sameLanguage) return found.get(sameLanguage)!;
  }
  return found.get([...found.keys()].sort()[0]!)!;
}

/**
 * The text of an item: the Organization's own label first, else the system label (an i18n key the
 * caller translates), else the code.
 */
export function itemLabel(item: Pick<CatalogItem, 'code' | 'labels' | 'labelKey'>, locale: string, defaultLocale: string | null, translate: (key: string) => string): string {
  return resolveLabel(item.labels, locale, defaultLocale) ?? (item.labelKey ? translate(item.labelKey) : item.code);
}

/** The options of a select over a kind's items, in the order the server gives them. */
export function catalogOptions(view: Pick<CatalogItems, 'items' | 'defaultLocale'>, locale: string, translate: (key: string) => string) {
  return view.items.map(item => ({ value: item.code, label: itemLabel(item, locale, view.defaultLocale, translate) }));
}

// ---------------------------------------------------------------------------------------------
// The item form: every field a string (inputs bind strings); empty means "not given"

/** The UI locales an Organization writes its labels in. */
export const LABEL_LOCALES = ['pt-br', 'en', 'es'] as const;

/** The mapping select's value for "no mapping" (a select item cannot have an empty value). */
export const NO_MAPPING = 'none';

export interface CatalogItemState {
  code: string;
  labels: Record<(typeof LABEL_LOCALES)[number], string>;
  activeFrom: string;
  /** `<pack>:<code>`, or `none`. */
  mapping: string;
}

export function catalogItemState(item: CatalogItem | null): CatalogItemState {
  return {
    code: item?.code ?? '',
    labels: { 'pt-br': item?.labels['pt-br'] ?? '', 'en': item?.labels.en ?? '', 'es': item?.labels.es ?? '' },
    activeFrom: '',
    mapping: item?.mapping ? `${item.mapping.pack}:${item.mapping.code}` : NO_MAPPING,
  };
}

const labelsOf = (state: CatalogItemState) => Object.fromEntries(Object.entries(state.labels).filter(([, text]) => text.trim() !== '').map(([locale, text]) => [locale, text.trim()]));

export function mappingOf(value: string): { pack: string; code: string } | null {
  const at = value.indexOf(':');
  return at > 0 ? { pack: value.slice(0, at), code: value.slice(at + 1) } : null;
}

/** The route input of a new item. */
export function newItemInput(kind: string, state: CatalogItemState) {
  return {
    kind,
    code: state.code.trim(),
    labels: labelsOf(state),
    activeFrom: state.activeFrom === '' ? null : state.activeFrom,
    mapping: mappingOf(state.mapping),
  };
}

/** The route input of a relabel. */
export const relabelInput = (state: CatalogItemState) => ({ labels: labelsOf(state) });

/** The mapping choices: every Official Item of every table found, as `<pack>:<code>`. */
export function mappingChoices(tables: readonly OfficialTable[], translate: (key: string) => string) {
  return tables.filter(table => table.status === 'found').flatMap(table => table.items.map(item => ({
    value: `${table.pack}:${item.code}`,
    label: `${translate(table.packLabelKey)} · ${item.code} · ${item.labelKey ? translate(item.labelKey) : item.code}`,
  })));
}

export const catalogItemSchema = z.object({
  code: z.string().trim().min(1, 'required').max(64),
  labels: z.object({ 'pt-br': z.string().max(200), 'en': z.string().max(200), 'es': z.string().max(200) }),
  activeFrom: z.string(),
  mapping: z.string(),
}).superRefine((state, ctx) => {
  if (Object.values(state.labels).every(text => text.trim() === '')) ctx.addIssue({ code: 'custom', path: ['labels'], message: 'required' });
});
