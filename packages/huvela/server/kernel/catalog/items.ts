/**
 * Catalog items: the Official Items a Country Pack's table holds for a kind on a date, beside the
 * Organization Items, and the commands that add, relabel, deactivate and map an Organization Item.
 * Official Items are read from the Statutory Dataset of the pack serving a Legal Entity on the date
 * asked; nothing about them is stored, so they cannot be edited, relabelled or reused.
 */
import { and, asc, count, eq, sql } from 'drizzle-orm';
import { recordAuditEvent } from '../audit';
import { type CountryHolder, dataset, packFor } from '../country';
import { HuvelaError } from '../errors';
import { type CommandContext, type OperationContext, defineCommand, defineQuery } from '../http';
import { type Id, defineSubjectKind } from '../ids';
import type { DefaultItem } from '../seeding';
import { type LegalEntityView, getLegalEntity, listLegalEntities } from '../structure';
import { LocalDate, TimeZone, today } from '../time';
import {
  type CatalogLabels, type CatalogSource, type OfficialMapping, activeOn, checkOrganizationCode, normalizeLabels, usableFor,
} from './domain/items';
import { type CatalogKind, type OfficialCatalogEntry, checkOfficialContent } from './ports';
import { catalogKind, catalogKinds } from './registry';
import { catalogItem } from './schema';

export const catalogItemKind = defineSubjectKind('catalog_item');

type ItemRow = typeof catalogItem.$inferSelect;

// ---------------------------------------------------------------------------------------------
// Views

/** A kind as screens show it. */
export interface CatalogKindView {
  readonly key: string;
  readonly labelKey: string;
  /** Copy key of what the kind is for, or `null`. */
  readonly descriptionKey: string | null;
  readonly example: boolean;
  /** Whether packs supply Official Items for it. */
  readonly official: boolean;
}

/** One item, official or the Organization's. */
export interface CatalogItemView {
  /** The Organization Item's id; `null` for an Official Item. */
  readonly id: Id | null;
  readonly kind: string;
  readonly code: string;
  readonly source: CatalogSource;
  /** The system label (an i18n key): an Official Item's, or that of an item a reference default added. */
  readonly labelKey: string | null;
  /** Labels the Organization wrote, by data locale; they win over `labelKey`. */
  readonly labels: CatalogLabels;
  /** The pack of an Official Item. */
  readonly pack: string | null;
  /** The table version an Official Item was read from. */
  readonly tableVersion: string | null;
  readonly mapping: OfficialMapping | null;
  readonly activeFrom: LocalDate | null;
  readonly activeUntil: LocalDate | null;
  /** For `If-Match`; `null` for an Official Item. */
  readonly version: number | null;
}

/** The items of a kind on a date. */
export interface CatalogItemsView {
  readonly kind: CatalogKindView;
  readonly on: LocalDate;
  /** The Organization's default data locale, the second choice when resolving a label. */
  readonly defaultLocale: string | null;
  readonly items: readonly CatalogItemView[];
}

/** One pack's table for a kind on a date, as the Settings page shows it. */
export interface OfficialTableView {
  readonly pack: string;
  readonly packLabelKey: string;
  /** `found`, or why there is no table: past its coverage (`stale_dataset`) or none in force (`unsupported`). */
  readonly status: 'found' | 'stale_dataset' | 'unsupported';
  readonly version: string | null;
  readonly coverageUntil: LocalDate | null;
  readonly mappingRequired: boolean;
  readonly items: readonly CatalogItemView[];
}

/** An Organization Item on the Settings page. */
export interface OrganizationItemView extends CatalogItemView {
  /** Active on the page's date. */
  readonly active: boolean;
  /** The packs in use that require a mapping this item lacks: it is not offered for their Legal Entities. */
  readonly needsMapping: readonly string[];
}

export interface CatalogKindDetail {
  readonly kind: CatalogKindView;
  readonly on: LocalDate;
  readonly defaultLocale: string | null;
  readonly tables: readonly OfficialTableView[];
  readonly items: readonly OrganizationItemView[];
}

export interface CatalogKindsView {
  readonly kinds: readonly (CatalogKindView & { readonly organizationItems: number })[];
}

/** What an area stores and sends for a code used on a Legal Entity's record. */
export interface ResolvedCatalogItem {
  readonly kind: string;
  readonly code: string;
  readonly source: CatalogSource;
  readonly labelKey: string | null;
  readonly labels: CatalogLabels;
  /** The Official Item the code stands for in the entity's pack: itself, or the item's mapping; `null` when none. */
  readonly official: OfficialMapping | null;
}

const kindView = (kind: CatalogKind): CatalogKindView => ({
  key: kind.key,
  labelKey: kind.labelKey,
  descriptionKey: kind.descriptionKey,
  example: kind.example,
  official: kind.dataset !== null,
});

const defaultLocaleOf = (ctx: OperationContext): string | null => ctx.organization.locales[0] ?? null;

const utcToday = (ctx: OperationContext): LocalDate => today(ctx.clock, TimeZone.utc);

function organizationView(row: ItemRow): CatalogItemView {
  return {
    id: row.id,
    kind: row.kind,
    code: row.code,
    source: 'organization',
    labelKey: row.labelKey,
    labels: row.labels,
    pack: null,
    tableVersion: null,
    mapping: row.officialPack && row.officialCode && row.officialVersion
      ? { pack: row.officialPack, code: row.officialCode, version: row.officialVersion }
      : null,
    activeFrom: row.activeFrom,
    activeUntil: row.activeUntil,
    version: row.version,
  };
}

// ---------------------------------------------------------------------------------------------
// Official tables

interface OfficialTable {
  readonly pack: string;
  readonly packLabelKey: string;
  readonly status: OfficialTableView['status'];
  readonly version: string | null;
  readonly coverageUntil: LocalDate | null;
  readonly mappingRequired: boolean;
  readonly items: readonly OfficialCatalogEntry[];
  readonly codes: ReadonlySet<string>;
}

/**
 * The pack's table for a kind on a date, or `null` when the kind has no Official Items. A kind with
 * a projection reads the dataset's content through it, so a statutory dataset in an area's own
 * shape lists its items here, with the same version.
 */
function officialTable(kind: CatalogKind, holder: CountryHolder, on: LocalDate): OfficialTable | null {
  if (kind.dataset === null) return null;
  const pack = packFor(holder);
  const base = { pack: pack.code, packLabelKey: pack.labelKey };
  const result = dataset(holder, kind.dataset, on);
  if (result.status === 'found') {
    const content = checkOfficialContent(kind.key, kind.project ? kind.project(result.content) : result.content);
    return {
      ...base,
      status: 'found',
      version: result.pin.version,
      coverageUntil: null,
      mappingRequired: content.mappingRequired,
      items: content.items,
      codes: new Set(content.items.map(item => item.code)),
    };
  }
  return {
    ...base,
    status: result.status,
    version: null,
    coverageUntil: result.status === 'stale_dataset' ? result.coverageUntil : null,
    mappingRequired: false,
    items: [],
    codes: new Set(),
  };
}

/** Whether an Organization Item may be used where this table applies (a required mapping is enforced). */
const usableIn = (item: CatalogItemView, table: OfficialTable): boolean =>
  usableFor(item, { code: table.pack, mappingRequired: table.mappingRequired, officialCodes: table.codes });

const officialViews = (kind: CatalogKind, table: OfficialTable): CatalogItemView[] => table.items.map(item => ({
  id: null,
  kind: kind.key,
  code: item.code,
  source: 'pack',
  labelKey: item.labelKey,
  labels: {},
  pack: table.pack,
  tableVersion: table.version,
  mapping: null,
  activeFrom: null,
  activeUntil: null,
  version: null,
}));

/** One Legal Entity per pack serving the Organization's Legal Entities, by pack code. */
async function packsInUse(ctx: OperationContext): Promise<Map<string, LegalEntityView>> {
  const byPack = new Map<string, LegalEntityView>();
  for (const entity of await listLegalEntities(ctx, { includeInactive: true })) {
    if (!byPack.has(entity.pack)) byPack.set(entity.pack, entity);
  }
  return new Map([...byPack.entries()].sort(([a], [b]) => a.localeCompare(b)));
}

async function organizationItems(ctx: OperationContext, kind: string): Promise<ItemRow[]> {
  return ctx.tx.select().from(catalogItem)
    .where(and(eq(catalogItem.organizationId, ctx.organization.id), eq(catalogItem.kind, kind)))
    .orderBy(asc(catalogItem.code));
}

// ---------------------------------------------------------------------------------------------
// Queries

/**
 * The items of a kind offered on a date. For a Legal Entity: the Official Items of the pack serving
 * it, then the Organization Items active on the date that may be used for it (where the pack
 * requires an Official Mapping, only the mapped ones). Without one: the Official Items of every pack
 * the Organization's Legal Entities use, then every Organization Item active on the date.
 */
export const catalogItems = defineQuery('catalog.items', async (ctx, input: { kind: string; on?: LocalDate | null; legalEntityId?: Id | null }): Promise<CatalogItemsView> => {
  const kind = catalogKind(input.kind);
  const rows = await organizationItems(ctx, kind.key);
  if (input.legalEntityId) {
    const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
    const on = input.on ?? today(ctx.clock, entity.timeZone);
    const table = officialTable(kind, entity, on);
    const own = rows.filter(row => activeOn(row, on)).map(organizationView).filter(item => table === null || usableIn(item, table));
    return { kind: kindView(kind), on, defaultLocale: defaultLocaleOf(ctx), items: [...(table ? officialViews(kind, table) : []), ...own] };
  }
  const on = input.on ?? utcToday(ctx);
  const official: CatalogItemView[] = [];
  for (const entity of (await packsInUse(ctx)).values()) {
    const table = officialTable(kind, entity, on);
    if (table) official.push(...officialViews(kind, table));
  }
  const own = rows.filter(row => activeOn(row, on)).map(organizationView);
  return { kind: kindView(kind), on, defaultLocale: defaultLocaleOf(ctx), items: [...official, ...own] };
});

/** A kind on the Settings page: each pack's table on the date with its version, and every Organization Item. */
export const catalogKindDetail = defineQuery('catalog.kind', async (ctx, input: { kind: string; on?: LocalDate | null }): Promise<CatalogKindDetail> => {
  const kind = catalogKind(input.kind);
  const on = input.on ?? utcToday(ctx);
  const tables: OfficialTable[] = [];
  for (const entity of (await packsInUse(ctx)).values()) {
    const table = officialTable(kind, entity, on);
    if (table) tables.push(table);
  }
  const items = (await organizationItems(ctx, kind.key)).map((row) => {
    const view = organizationView(row);
    return {
      ...view,
      active: activeOn(row, on),
      needsMapping: tables.filter(table => table.status === 'found' && !usableIn(view, table)).map(table => table.pack),
    };
  });
  return {
    kind: kindView(kind),
    on,
    defaultLocale: defaultLocaleOf(ctx),
    tables: tables.map(table => ({
      pack: table.pack,
      packLabelKey: table.packLabelKey,
      status: table.status,
      version: table.version,
      coverageUntil: table.coverageUntil,
      mappingRequired: table.mappingRequired,
      items: officialViews(kind, table),
    })),
    items,
  };
});

/** Every registered kind, with how many Organization Items it holds. */
export const catalogKindList = defineQuery('catalog.kinds', async (ctx, _input: Record<string, never>): Promise<CatalogKindsView> => {
  const counts = await ctx.tx.select({ kind: catalogItem.kind, items: count() }).from(catalogItem)
    .where(eq(catalogItem.organizationId, ctx.organization.id))
    .groupBy(catalogItem.kind);
  const byKind = new Map(counts.map(row => [row.kind, Number(row.items)]));
  return { kinds: catalogKinds().map(kind => ({ ...kindView(kind), organizationItems: byKind.get(kind.key) ?? 0 })) };
});

/**
 * What a code means when an area uses it on a Legal Entity's record on a date: the item, and the
 * Official Item it stands for in the entity's pack (what a government file carries). Refused when
 * the code is no item of the kind on that date (`not_found`), when the pack requires a mapping the
 * item lacks (`mapping_required`), or when the pack's table is past its coverage (`stale_dataset`).
 */
export const resolveCatalogItem = defineQuery('catalog.resolve', async (ctx, input: { kind: string; code: string; on: LocalDate; legalEntityId: Id }): Promise<ResolvedCatalogItem> => {
  const kind = catalogKind(input.kind);
  const entity = await getLegalEntity(ctx, { id: input.legalEntityId });
  const table = officialTable(kind, entity, input.on);
  if (table?.status === 'stale_dataset') {
    throw new HuvelaError('stale_dataset', {
      i18nKey: 'huvela.catalog.errors.stale_table',
      params: { coverageUntil: table.coverageUntil! },
      message: `catalog: the ${table.pack} table of ${kind.key} is not covered on ${input.on}`,
    });
  }
  const official = table?.items.find(item => item.code === input.code);
  if (table && official) {
    return { kind: kind.key, code: official.code, source: 'pack', labelKey: official.labelKey, labels: {}, official: { pack: table.pack, code: official.code, version: table.version! } };
  }
  const [row] = await ctx.tx.select().from(catalogItem)
    .where(and(eq(catalogItem.organizationId, ctx.organization.id), eq(catalogItem.kind, kind.key), eq(catalogItem.code, input.code)));
  if (!row || !activeOn(row, input.on)) throw unknownItem(kind.key, input.code);
  const view = organizationView(row);
  if (table && !usableIn(view, table)) throw refuse('domain_rule_violated', 'mapping_required', null, { pack: table.pack });
  return {
    kind: kind.key,
    code: view.code,
    source: 'organization',
    labelKey: view.labelKey,
    labels: view.labels,
    official: view.mapping && view.mapping.pack === entity.pack ? view.mapping : null,
  };
});

// ---------------------------------------------------------------------------------------------
// Commands

/** A typed refusal that names the input field, so a form marks it. */
function refuse(code: 'invalid_input' | 'domain_rule_violated', rule: string, field: string | null, params: Record<string, string> = {}): HuvelaError {
  const i18nKey = `huvela.catalog.errors.${rule}`;
  return new HuvelaError(code, {
    i18nKey,
    params,
    message: `catalog: ${rule}`,
    details: field ? { issues: [{ path: [field], code: rule, message: i18nKey }], rule } : { rule },
  });
}

function unknownItem(kind: string, code: string): HuvelaError {
  return new HuvelaError('not_found', { i18nKey: 'huvela.catalog.errors.unknown_item', params: { kind, code }, message: `catalog: no item ${code} of ${kind}` });
}

function labelsOrRefuse(labels: CatalogLabels): CatalogLabels {
  const normalized = normalizeLabels(labels);
  if ('refused' in normalized) throw refuse('invalid_input', normalized.refused, 'labels');
  return normalized.labels;
}

async function itemById(ctx: OperationContext, id: Id, options: { lock?: boolean } = {}): Promise<ItemRow> {
  const query = ctx.tx.select().from(catalogItem).where(and(eq(catalogItem.organizationId, ctx.organization.id), eq(catalogItem.id, id)));
  const [row] = await (options.lock ? query.for('update') : query);
  if (!row) throw new HuvelaError('not_found', { params: { subject: 'catalog_item' }, message: 'catalog: no item' });
  catalogKind(row.kind);
  return row;
}

/** Every official code of the kind in the tables of the packs in use, on each date given. */
async function officialCodes(ctx: OperationContext, kind: CatalogKind, dates: readonly LocalDate[]): Promise<Set<string>> {
  const codes = new Set<string>();
  for (const entity of (await packsInUse(ctx)).values()) {
    for (const on of dates) {
      for (const code of officialTable(kind, entity, on)?.codes ?? []) codes.add(code);
    }
  }
  return codes;
}

/** An Official Mapping checked against the pack's table on the date, with the table version it was made against. */
async function checkMapping(ctx: OperationContext, kind: CatalogKind, mapping: { pack: string; code: string }, on: LocalDate): Promise<OfficialMapping> {
  const entity = (await packsInUse(ctx)).get(mapping.pack);
  if (!entity) throw refuse('invalid_input', 'unknown_pack', 'mapping', { pack: mapping.pack });
  const table = officialTable(kind, entity, on);
  if (!table || table.status !== 'found') throw refuse('domain_rule_violated', 'no_official_table', 'mapping', { pack: mapping.pack });
  if (!table.codes.has(mapping.code)) throw refuse('invalid_input', 'unknown_official_code', 'mapping', { code: mapping.code });
  return { pack: table.pack, code: mapping.code, version: table.version! };
}

interface NewItem {
  readonly code: string;
  readonly labels: CatalogLabels;
  readonly labelKey: string | null;
  readonly activeFrom: LocalDate;
  readonly mapping: { pack: string; code: string } | null;
}

async function insertItem(ctx: CommandContext, kind: CatalogKind, input: NewItem): Promise<ItemRow> {
  const code = input.code.trim();
  const labels = input.labelKey !== null && Object.keys(input.labels).length === 0 ? {} : labelsOrRefuse(input.labels);
  const refused = checkOrganizationCode(code, await officialCodes(ctx, kind, [input.activeFrom, utcToday(ctx)]));
  if (refused === 'invalid_code') throw refuse('invalid_input', 'invalid_code', 'code');
  if (refused === 'official_code') throw refuse('domain_rule_violated', 'official_code', 'code', { code });
  const [taken] = await ctx.tx.select({ id: catalogItem.id }).from(catalogItem)
    .where(and(eq(catalogItem.organizationId, ctx.organization.id), eq(catalogItem.kind, kind.key), eq(catalogItem.code, code)));
  if (taken) throw refuse('domain_rule_violated', 'code_taken', 'code', { code });
  const now = utcToday(ctx);
  const mappedOn = LocalDate.compare(input.activeFrom, now) > 0 ? input.activeFrom : now;
  const mapping = input.mapping ? await checkMapping(ctx, kind, input.mapping, mappedOn) : null;
  const [row] = await ctx.tx.insert(catalogItem).values({
    organizationId: ctx.organization.id,
    kind: kind.key,
    code,
    labelKey: input.labelKey,
    labels,
    officialPack: mapping?.pack ?? null,
    officialCode: mapping?.code ?? null,
    officialVersion: mapping?.version ?? null,
    activeFrom: input.activeFrom,
  }).returning();
  await recordAuditEvent(ctx, {
    action: 'catalog.item.added',
    subject: { kind: catalogItemKind, id: row!.id },
    changes: [{
      table: catalogItem,
      id: row!.id,
      fields: [
        { column: catalogItem.kind, to: kind.key },
        { column: catalogItem.code, to: code },
        catalogItem.labels,
        ...(mapping ? [{ column: catalogItem.officialCode, to: mapping.code }] : []),
      ],
    }],
  });
  return row!;
}

export interface CatalogItemInput {
  readonly kind: string;
  readonly code: string;
  /** Labels by data locale; at least one. */
  readonly labels: CatalogLabels;
  /** Default: today (UTC). */
  readonly activeFrom?: LocalDate | null;
  /** The Official Item it stands for in a pack. */
  readonly mapping?: { readonly pack: string; readonly code: string } | null;
}

/** Adds an Organization Item to a kind. Its code is the Organization's own and never an official code of the kind. */
export const addCatalogItem = defineCommand('catalog.addItem', async (ctx, input: CatalogItemInput): Promise<CatalogItemView> => {
  const kind = catalogKind(input.kind);
  const row = await insertItem(ctx, kind, {
    code: input.code,
    labels: input.labels,
    labelKey: null,
    activeFrom: input.activeFrom ?? utcToday(ctx),
    mapping: input.mapping ?? null,
  });
  return organizationView(row);
});

/** Replaces an Organization Item's labels (send its `version`). An Official Item has no id and cannot be relabelled. */
export const relabelCatalogItem = defineCommand('catalog.relabelItem', async (ctx, input: { id: Id; labels: CatalogLabels }): Promise<CatalogItemView> => {
  const row = await itemById(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const labels = labelsOrRefuse(input.labels);
  const [updated] = await ctx.tx.update(catalogItem).set({ labels, version: sql`${catalogItem.version} + 1` }).where(eq(catalogItem.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'catalog.item.relabeled',
    subject: { kind: catalogItemKind, id: row.id },
    changes: [{ table: catalogItem, id: row.id, fields: [catalogItem.labels] }],
  });
  return organizationView(updated!);
});

/** Stops offering an Organization Item from a date (default today, UTC); it stays readable on earlier dates. */
export const deactivateCatalogItem = defineCommand('catalog.deactivateItem', async (ctx, input: { id: Id; from?: LocalDate | null }): Promise<CatalogItemView> => {
  const row = await itemById(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const from = input.from ?? utcToday(ctx);
  if (LocalDate.compare(from, row.activeFrom) <= 0) throw refuse('domain_rule_violated', 'deactivate_before_start', 'from', { activeFrom: row.activeFrom });
  if (row.activeUntil !== null && LocalDate.compare(row.activeUntil, from) <= 0) throw refuse('domain_rule_violated', 'already_inactive', 'from', { activeUntil: row.activeUntil });
  const [updated] = await ctx.tx.update(catalogItem).set({ activeUntil: from, version: sql`${catalogItem.version} + 1` }).where(eq(catalogItem.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: 'catalog.item.deactivated',
    subject: { kind: catalogItemKind, id: row.id },
    changes: [{ table: catalogItem, id: row.id, fields: [{ column: catalogItem.activeUntil, from: row.activeUntil, to: from }] }],
  });
  return organizationView(updated!);
});

/**
 * Maps an Organization Item to an Official Item of a pack in use, checked against that pack's table
 * on `on` (default today, UTC) and recorded with the table version; `mapping: null` removes it.
 */
export const mapCatalogItem = defineCommand('catalog.mapItem', async (ctx, input: { id: Id; mapping: { pack: string; code: string } | null; on?: LocalDate | null }): Promise<CatalogItemView> => {
  const row = await itemById(ctx, input.id, { lock: true });
  ctx.expectVersion(row.version);
  const mapping = input.mapping ? await checkMapping(ctx, catalogKind(row.kind), input.mapping, input.on ?? utcToday(ctx)) : null;
  const [updated] = await ctx.tx.update(catalogItem).set({
    officialPack: mapping?.pack ?? null,
    officialCode: mapping?.code ?? null,
    officialVersion: mapping?.version ?? null,
    version: sql`${catalogItem.version} + 1`,
  }).where(eq(catalogItem.id, row.id)).returning();
  await recordAuditEvent(ctx, {
    action: mapping ? 'catalog.item.mapped' : 'catalog.item.unmapped',
    subject: { kind: catalogItemKind, id: row.id },
    changes: [{
      table: catalogItem,
      id: row.id,
      fields: [
        { column: catalogItem.officialPack, from: row.officialPack, to: mapping?.pack ?? null },
        { column: catalogItem.officialCode, from: row.officialCode, to: mapping?.code ?? null },
        { column: catalogItem.officialVersion, from: row.officialVersion, to: mapping?.version ?? null },
      ],
    }],
  });
  return organizationView(updated!);
});

/** Starter items hold on any date a record may carry. */
const STARTER_FROM = LocalDate.parse('1900-01-01');

const addStarterItem = defineCommand('catalog.addStarterItem', async (ctx, input: { kind: string; code: string; labelKey: string; mapping: { pack: string; code: string } | null }) => {
  const kind = catalogKind(input.kind);
  await insertItem(ctx, kind, { code: input.code, labels: {}, labelKey: input.labelKey, activeFrom: STARTER_FROM, mapping: input.mapping });
});

/**
 * Starter items of a kind as reference defaults, for the declaring area's `defaults.ts`:
 * Organization Items with a system label (an i18n key) the Organization may relabel or deactivate.
 * Each is inserted once per Organization and never overwritten; a code the Organization already
 * holds is left alone.
 *
 * ```ts
 * export const defaults = defineDefaults(catalogStarterItems(unitType, [
 *   { code: 'department', labelKey: 'huvela.org.unit_types.department' },
 * ]));
 * ```
 */
export function catalogStarterItems(
  kind: CatalogKind,
  items: readonly { readonly code: string; readonly labelKey: string; readonly mapping?: { readonly pack: string; readonly code: string } }[],
  options: { readonly version?: number } = {},
): DefaultItem[] {
  return items.map(item => ({
    key: `catalog.${kind.key}.${item.code}`,
    version: options.version ?? 1,
    async insert(ctx: CommandContext) {
      const [taken] = await ctx.tx.select({ id: catalogItem.id }).from(catalogItem)
        .where(and(eq(catalogItem.organizationId, ctx.organization.id), eq(catalogItem.kind, kind.key), eq(catalogItem.code, item.code)));
      if (taken) return;
      await addStarterItem(ctx, { kind: kind.key, code: item.code, labelKey: item.labelKey, mapping: item.mapping ?? null });
    },
  }));
}
