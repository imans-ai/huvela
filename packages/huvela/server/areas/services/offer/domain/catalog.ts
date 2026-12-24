/**
 * The pure rules of the Service Catalog (ADR 0090): who a Service opens for, how HR's overlay
 * narrows and re-orders it, how the catalogue is grouped, how a search term matches, and how the
 * rows of every request source become one list of My requests.
 */

/** The categories of the catalogue, in the order the page shows them. */
export const SERVICE_CATEGORIES = ['my_data', 'time_off', 'pay', 'documents', 'equipment', 'learning', 'health_safety', 'team', 'other'] as const;
export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];

/** `launch` opens the owner's page to start something; `instant` shows something at once (a document, a balance). */
export const FULFILMENTS = ['launch', 'instant'] as const;
export type Fulfilment = (typeof FULFILMENTS)[number];

/** Who may open a Service: any person it applies to, or a person who manages someone today. */
export const OPENERS = ['self', 'manager'] as const;
export type Opener = (typeof OPENERS)[number];

/** The Actor Stages a Service may be open in: the catalogue is never open before the first day. */
export const SERVICE_STAGES = ['worker', 'former'] as const;
export type ServiceStage = (typeof SERVICE_STAGES)[number];

/** The data locales an overlay label may be written in. */
export const LABEL_LOCALES = ['pt-br', 'en', 'es'] as const;
export type LabelLocale = (typeof LABEL_LOCALES)[number];
export type ServiceLabels = Partial<Record<LabelLocale, string>>;

/** The longest overlay label. */
export const MAX_LABEL = 120;
/** Featured Services the catalogue shows above the categories (the Home card shows the same three). */
export const FEATURED_CAP = 3;

/** What the catalogue knows about the viewer today. */
export interface ServiceViewer {
  /** `null` for an actor linked to no Person: the catalogue is a person's. */
  readonly stage: 'pre_hire' | 'worker' | 'former' | null;
  /** Heads at least one direct report today, through the relationships considered. */
  readonly manages: boolean;
}

/** Whether a Service's stages and openers let the viewer open it. */
export function opensFor(service: { readonly openers: readonly Opener[]; readonly stages: readonly ServiceStage[] }, viewer: ServiceViewer): boolean {
  if (viewer.stage === null || viewer.stage === 'pre_hire') return false;
  if (!service.stages.includes(viewer.stage)) return false;
  return service.openers.includes('self') || (service.openers.includes('manager') && viewer.manages);
}

/** One Service as the catalogue arranges it. */
export interface ArrangedEntry {
  readonly key: string;
  readonly category: ServiceCategory;
  readonly order: number | null;
  readonly featured: boolean;
  /** Registration order, which breaks ties. */
  readonly position: number;
}

export interface Arranged<T extends ArrangedEntry> {
  readonly featured: readonly T[];
  readonly categories: readonly { readonly category: ServiceCategory; readonly services: readonly T[] }[];
}

const byOrder = (a: ArrangedEntry, b: ArrangedEntry) =>
  (a.order ?? Number.POSITIVE_INFINITY) - (b.order ?? Number.POSITIVE_INFINITY) || a.position - b.position;

/**
 * The catalogue: categories in their fixed order, each with its Services by order then
 * registration; empty categories left out; the first `FEATURED_CAP` featured Services in the
 * same order, which stay in their category as well.
 */
export function arrange<T extends ArrangedEntry>(entries: readonly T[]): Arranged<T> {
  const sorted = [...entries].sort((a, b) => SERVICE_CATEGORIES.indexOf(a.category) - SERVICE_CATEGORIES.indexOf(b.category) || byOrder(a, b));
  const categories = SERVICE_CATEGORIES
    .map(category => ({ category, services: sorted.filter(entry => entry.category === category) }))
    .filter(group => group.services.length > 0);
  const featured = [...entries].filter(entry => entry.featured).sort(byOrder).slice(0, FEATURED_CAP);
  return { featured, categories };
}

/** The overlay labels, trimmed, without empty ones; or the problem when a locale is unknown or a label is not short text. */
export function cleanLabels(labels: Readonly<Record<string, unknown>>): { readonly labels: ServiceLabels } | { readonly problem: 'unknown_locale' | 'label_too_long' | 'label_not_text'; readonly locale: string } {
  const out: ServiceLabels = {};
  for (const [locale, value] of Object.entries(labels)) {
    if (!(LABEL_LOCALES as readonly string[]).includes(locale)) return { problem: 'unknown_locale', locale };
    if (value === null || value === undefined) continue;
    if (typeof value !== 'string') return { problem: 'label_not_text', locale };
    const text = value.trim().replace(/\s+/g, ' ');
    if (text === '') continue;
    if ([...text].length > MAX_LABEL) return { problem: 'label_too_long', locale };
    out[locale as LabelLocale] = text;
  }
  return { labels: out };
}

/**
 * How well a folded search text matches a Service: `0` when every word of the search starts a word
 * of a title, `1` when it does so in the keywords, `null` when neither (title and keyword matches
 * before anything else). Texts are folded by the caller.
 */
export function matchRank(folded: string, texts: { readonly titles: readonly string[]; readonly keywords: readonly string[] }): 0 | 1 | null {
  const terms = words(folded);
  if (terms.length === 0) return null;
  const hits = (text: string) => {
    const own = words(text);
    return terms.every(term => own.some(word => word.startsWith(term)));
  };
  if (texts.titles.some(hits)) return 0;
  if (texts.keywords.some(hits)) return 1;
  return null;
}

function words(text: string): string[] {
  return text.split(/[^\p{L}\p{N}]+/u).filter(word => word !== '');
}

// ---------------------------------------------------------------------------------------------
// My requests

/** Where a person's request stands, the same four words for every source. */
export const REQUEST_STATES = ['waiting_for_you', 'in_progress', 'done', 'cancelled'] as const;
export type RequestState = (typeof REQUEST_STATES)[number];

/** `open`: waiting for the person or in progress; `closed`: done or cancelled. */
export const REQUEST_SCOPES = ['open', 'closed'] as const;
export type RequestScope = (typeof REQUEST_SCOPES)[number];

/** Rows per page of My requests. */
export const REQUESTS_PAGE = 20;

export function inScope(state: RequestState, scope: RequestScope): boolean {
  return scope === 'open' ? state === 'waiting_for_you' || state === 'in_progress' : state === 'done' || state === 'cancelled';
}

const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;
const ROW_KIND = /^[a-z][a-z0-9_]*$/;
const HREF = /^\/huvela(?:[/?#]|$)/;

/** Why a source's row is refused, or `null` when it is well formed. A row must say whether it is restricted. */
export function problemOfRow(row: Readonly<Record<string, unknown>>): string | null {
  if (typeof row.id !== 'string' || row.id === '') return 'a row has no id';
  if (typeof row.restricted !== 'boolean') return `row ${row.id} does not say whether it is restricted`;
  if (typeof row.waitingForYou !== 'boolean') return `row ${row.id} does not say whether it waits for the person`;
  if (!(REQUEST_STATES as readonly unknown[]).includes(row.state)) return `row ${row.id} has state ${String(row.state)}`;
  if (typeof row.kind !== 'string' || !ROW_KIND.test(row.kind)) return `row ${row.id} has kind ${String(row.kind)}`;
  if (typeof row.to !== 'string' || !HREF.test(row.to) || row.to.includes('//')) return `row ${row.id} links outside /huvela`;
  if (typeof row.updatedAt !== 'string' || !INSTANT.test(row.updatedAt)) return `row ${row.id} has no instant`;
  const title = row.title;
  const titled = (typeof title === 'string' && title.trim() !== '')
    || (typeof title === 'object' && title !== null && typeof (title as { key?: unknown }).key === 'string');
  if (!titled) return `row ${row.id} has no title`;
  if (row.reference !== undefined && row.reference !== null && typeof row.reference !== 'string') return `row ${row.id} has a reference that is not text`;
  return null;
}

/** Where a page of the merged list starts: after the row updated at `at` with `key`. */
export interface RequestCursor {
  readonly at: string;
  readonly key: string;
}

export function encodeCursor(cursor: RequestCursor): string {
  return Buffer.from(JSON.stringify([cursor.at, cursor.key]), 'utf8').toString('base64url');
}

/** The cursor a page was given, or `null` when the text is not one. */
export function decodeCursor(text: string): RequestCursor | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(text, 'base64url').toString('utf8'));
    if (!Array.isArray(value) || value.length !== 2) return null;
    const [at, key] = value as unknown[];
    if (typeof at !== 'string' || !INSTANT.test(at) || typeof key !== 'string' || key === '') return null;
    return { at, key };
  }
  catch {
    return null;
  }
}

/** A row of the merged list, keyed by its source. */
export interface MergeRow {
  readonly key: string;
  readonly updatedAt: string;
}

/** Newest first; rows updated at the same instant in key order, so that a cursor is exact. */
export function compareRows(a: MergeRow, b: MergeRow): number {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt < b.updatedAt ? 1 : -1;
  return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
}

/**
 * One page of the rows of every source: merged newest first, the rows at or before the cursor left
 * out, at most `size`, with the cursor of the next page when more rows were read.
 */
export function mergePage<T extends MergeRow>(rows: readonly T[], cursor: RequestCursor | null, size: number): { readonly items: readonly T[]; readonly next: RequestCursor | null } {
  const after = cursor === null
    ? [...rows]
    : rows.filter(row => compareRows(row, { key: cursor.key, updatedAt: cursor.at }) > 0);
  after.sort(compareRows);
  const seen = new Set<string>();
  const unique = after.filter((row) => {
    if (seen.has(row.key)) return false;
    seen.add(row.key);
    return true;
  });
  const items = unique.slice(0, size);
  const last = items[items.length - 1];
  return { items, next: unique.length > size && last ? { at: last.updatedAt, key: last.key } : null };
}
