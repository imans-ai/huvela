/**
 * The Service Catalog as a person reads it (ADR 0090):
 *
 * - `catalog(ctx, { relationshipId? })`: what the viewer may use today, grouped by category, with
 *   up to three featured Services. A Service is listed when its owner opened it for the viewer's
 *   Actor Stage, the viewer is among its openers (`manager`: heads someone today), holds the Host
 *   Permission it names, HR has not hidden it, the overlay's Audience (if any) addresses the
 *   viewer, and the owner's own condition holds. With `relationshipId` (one of the viewer's own
 *   relationships in force) the Audience and the reporting line are read for that relationship
 *   only.
 * - `service(ctx, { key })`: one Service the viewer may use, or `not_found`.
 * - `searchCatalog(ctx, { folded, limit })`: the search source `services.catalog`, over the same
 *   Services: name matches before keyword matches.
 * - `askHrLink(ctx, { serviceKey? })`: the "Ask HR" record link the intranet renders, checked
 *   against the viewer, or `null`.
 *
 * Everyone reads only their own catalogue: there is no subject but the viewer, and the capability
 * `huvela.services.for_me` (open to workers and former workers) is the gate. An actor linked to no
 * Person gets an empty catalogue that says so.
 */
import { and, eq } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { audienceMatches } from '../../../kernel/audience';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type NavText, foldSearchText } from '../../../kernel/nav';
import { people } from '../../../kernel/people-port';
import { type BulletinView, catalogBulletins } from './bulletins';
import type { LocalDate } from '../../../kernel/time';
import {
  type ArrangedEntry, type Fulfilment, LABEL_LOCALES, type LabelLocale, type ServiceCategory, type ServiceLabels, type ServiceViewer, arrange, matchRank,
  opensFor,
} from './domain/catalog';
import { notFound } from './errors';
import { CATALOG_PAGE, OFFER_KEY, SERVICES_FOR_ME, servicesToday } from './kinds';
import { type DeskServiceEntry, deskServiceEntries } from './desk-services';
import { isDeskServiceKey } from './domain/desk-service';
import { type LinkedService, type ServiceViewerFacts, linkedServices } from './registry';
import { servicesLinkedServiceOverride } from './schema';

export type OverrideRow = typeof servicesLinkedServiceOverride.$inferSelect;

/** One Service as the person sees it. */
export interface ServiceView {
  readonly key: string;
  /** A Linked Service starts on its owner's page; a Desk Service opens its form here. */
  readonly kind: 'linked' | 'desk';
  readonly fulfilment: Fulfilment;
  readonly category: ServiceCategory;
  /** The owner's name for it; `labels` holds HR's, per data locale, which wins where present. */
  readonly labelKey: string;
  readonly labels: ServiceLabels;
  readonly summaryKey: string;
  /** A Desk Service's summary per data locale (HR's words); empty for a Linked Service. */
  readonly summaries: ServiceLabels;
  /** Where it starts: the owner's page. */
  readonly href: string;
  readonly featured: boolean;
}

export interface CatalogView {
  readonly bulletins: readonly BulletinView[];
  /** The viewer is linked to a Person; without one there is no catalogue to show. */
  readonly linked: boolean;
  readonly featured: readonly ServiceView[];
  readonly categories: readonly { readonly category: ServiceCategory; readonly services: readonly ServiceView[] }[];
}

/** The viewer, as the catalogue decides on them today. */
export interface CatalogViewer extends ServiceViewer {
  readonly personId: Id | null;
  readonly relationshipIds: readonly Id[];
  /** The relationship the catalogue was asked for, if one. */
  readonly asked: Id | null;
  readonly on: LocalDate;
}

/** The viewer: their Person, Actor Stage, the relationships considered and whether they manage anyone. */
export async function viewerOf(ctx: OperationContext, relationshipId: Id | null = null): Promise<CatalogViewer> {
  const access = await accessContext(ctx);
  const on = servicesToday(ctx);
  if (access.personId === null) return { personId: null, stage: null, manages: false, relationshipIds: [], asked: null, on };
  if (relationshipId !== null && !access.relationshipIds.includes(relationshipId)) throw notFound('relationship');
  const relationshipIds = relationshipId === null ? access.relationshipIds : [relationshipId];
  let manages = false;
  for (const id of relationshipIds) {
    if ((await people(ctx).reports(ctx, { managerRelationshipId: id, on, depth: 1 })).length > 0) {
      manages = true;
      break;
    }
  }
  return { personId: access.personId, stage: access.stage, manages, relationshipIds, asked: relationshipId, on };
}

/** HR's overlays of the Organization, by Service key. */
export async function overridesOf(ctx: OperationContext): Promise<Map<string, OverrideRow>> {
  const rows = await ctx.tx.select().from(servicesLinkedServiceOverride).where(eq(servicesLinkedServiceOverride.organizationId, ctx.organization.id));
  return new Map(rows.map(row => [row.serviceKey, row]));
}

export async function findOverride(ctx: OperationContext, key: string, options: { lock?: boolean } = {}): Promise<OverrideRow | null> {
  const query = ctx.tx.select().from(servicesLinkedServiceOverride)
    .where(and(eq(servicesLinkedServiceOverride.organizationId, ctx.organization.id), eq(servicesLinkedServiceOverride.serviceKey, key)));
  const [row] = options.lock ? await query.for('update') : await query;
  return row ?? null;
}

async function addressed(ctx: OperationContext, viewer: CatalogViewer, version: Id): Promise<boolean> {
  if (viewer.asked !== null) return audienceMatches(ctx, { version, on: viewer.on, relationshipId: viewer.asked });
  if (viewer.personId === null) return false;
  return audienceMatches(ctx, { version, on: viewer.on, personId: viewer.personId });
}

interface OpenService {
  readonly service: LinkedService;
  readonly override: OverrideRow | null;
}

/** The Linked Services open to the viewer, in registration order, each with HR's overlay. */
async function openServices(ctx: OperationContext, viewer: CatalogViewer): Promise<OpenService[]> {
  const stage = viewer.stage;
  if (!ctx.can(SERVICES_FOR_ME) || viewer.personId === null || (stage !== 'worker' && stage !== 'former')) return [];
  const facts: ServiceViewerFacts = { personId: viewer.personId, relationshipIds: viewer.relationshipIds, stage, manages: viewer.manages };
  const overrides = await overridesOf(ctx);
  const open: OpenService[] = [];
  for (const service of linkedServices()) {
    const override = overrides.get(service.key) ?? null;
    if (override?.hidden) continue;
    if (!opensFor(service, viewer)) continue;
    if (service.permission && !ctx.can(service.permission)) continue;
    if (override?.audienceVersionId && !await addressed(ctx, viewer, override.audienceVersionId)) continue;
    if (service.available && !await service.available(ctx, facts)) continue;
    open.push({ service, override });
  }
  return open;
}

interface Entry extends ArrangedEntry {
  readonly view: ServiceView;
}

function entryOf({ service, override }: OpenService): Entry {
  const category = override?.category ?? service.category;
  const featured = override?.featured ?? false;
  return {
    key: service.key,
    category,
    featured,
    order: override?.sortOrder ?? null,
    position: service.position,
    view: {
      key: service.key,
      kind: 'linked',
      fulfilment: service.fulfilment,
      category,
      labelKey: service.labelKey,
      labels: override?.labels ?? {},
      summaryKey: service.summaryKey,
      summaries: {},
      href: service.route,
      featured,
    },
  };
}

/** Desk Services come after the Linked Services of their category unless HR orders them; "Talk to HR" always last. */
const DESK_POSITION = 100_000;
const LAST_POSITION = 1_000_000;

/** The published Desk Services open to the viewer: the same stage, opener and Audience rules. */
async function openDeskServices(ctx: OperationContext, viewer: CatalogViewer): Promise<DeskServiceEntry[]> {
  const stage = viewer.stage;
  if (!ctx.can(SERVICES_FOR_ME) || viewer.personId === null || (stage !== 'worker' && stage !== 'former')) return [];
  return deskServiceEntries(ctx, { personId: viewer.personId, stage, manages: viewer.manages, asked: viewer.asked, on: viewer.on });
}

function deskEntryOf({ row }: DeskServiceEntry, index = 0): Entry {
  return {
    key: row.key,
    category: row.category,
    featured: row.featured,
    order: row.last ? null : row.sortOrder,
    position: row.last ? LAST_POSITION + index : DESK_POSITION + index,
    view: {
      key: row.key,
      kind: 'desk',
      fulfilment: 'launch',
      category: row.category,
      labelKey: 'huvela.services.desk.service.label',
      labels: row.labels,
      summaryKey: 'huvela.services.desk.service.summary',
      summaries: row.summaries,
      href: `${CATALOG_PAGE}/${row.key}`,
      featured: row.featured,
    },
  };
}

export async function managerOffers(ctx: OperationContext): Promise<readonly ServiceView[]> {
  const viewer = await viewerOf(ctx);
  if (viewer.stage !== 'worker' || !viewer.manages) return [];
  return [
    ...(await openServices(ctx, viewer)).filter(item => item.service.openers.includes('manager')).map(item => entryOf(item).view),
    ...(await openDeskServices(ctx, viewer)).filter(item => item.version.terms.openers.some(opener => opener === 'manager_about' || opener === 'manager_on_behalf')).map((item, index) => deskEntryOf(item, index).view),
  ];
}

/** What the viewer may use today, grouped by category, with the featured Services first. */
export const catalog = defineQuery('services.catalog', async (ctx, input: { relationshipId?: Id | null }): Promise<CatalogView> => {
  const viewer = await viewerOf(ctx, input.relationshipId ?? null);
  const arranged = arrange([...(await openServices(ctx, viewer)).map(entryOf), ...(await openDeskServices(ctx, viewer)).map(deskEntryOf)]);
  return {
    linked: viewer.personId !== null,
    bulletins: await catalogBulletins(ctx, viewer, new Set(arranged.categories.flatMap(group => group.services.map(item => item.key)))),
    featured: arranged.featured.map(entry => entry.view),
    categories: arranged.categories.map(group => ({ category: group.category, services: group.services.map(entry => entry.view) })),
  };
});

/** One Service the viewer may use; `not_found` for one that is unknown, hidden or not for them. */
export const service = defineQuery('services.service', async (ctx, input: { key: string }): Promise<ServiceView> => {
  const viewer = await viewerOf(ctx);
  if (isDeskServiceKey(input.key)) {
    const desk = (await openDeskServices(ctx, viewer)).find(item => item.row.key === input.key);
    if (!desk) throw notFound('service');
    return deskEntryOf(desk).view;
  }
  const found = (await openServices(ctx, viewer)).find(item => item.service.key === input.key);
  if (!found) throw notFound('service');
  return entryOf(found).view;
});

/** The Organization's default data locale, as one of the locales a Service carries words in. */
export function dataLocale(ctx: OperationContext): LabelLocale {
  const first = (ctx.organization.locales[0] ?? '').toLowerCase();
  const locale = first === 'pt' ? 'pt-br' : first;
  return (LABEL_LOCALES as readonly string[]).includes(locale) ? locale as LabelLocale : 'pt-br';
}

/** A search hit of the catalogue. */
export interface CatalogHit {
  readonly title: string;
  readonly href: string;
  readonly kind: 'service';
}

/**
 * The Services the viewer may use that match a folded search text, best first: every word of the
 * search starts a word of a name (the owner's, in any locale, or HR's label), then of a keyword.
 * The title shown is HR's label or the owner's name in the Organization's data locale.
 */
export const searchCatalog = defineQuery('services.searchCatalog', async (ctx, input: { folded: string; limit: number }): Promise<readonly CatalogHit[]> => {
  const viewer = await viewerOf(ctx);
  const open = await openServices(ctx, viewer);
  const locale = dataLocale(ctx);
  const ranked = open.flatMap(({ service, override }) => {
    const labels = override?.labels ?? {};
    const own = Object.values(labels).filter((label): label is string => typeof label === 'string');
    const titles = [...LABEL_LOCALES.map(item => service.searchTerms[item][0]), ...own].map(foldSearchText);
    const keywords = LABEL_LOCALES.flatMap(item => service.searchTerms[item].slice(1)).map(foldSearchText);
    const rank = matchRank(input.folded, { titles, keywords });
    if (rank === null) return [];
    return [{ rank, position: service.position, hit: { title: labels[locale] ?? service.searchTerms[locale][0], href: service.route, kind: 'service' as const } }];
  });
  (await openDeskServices(ctx, viewer)).forEach(({ row }, index) => {
    const titles = Object.values(row.labels).filter((label): label is string => typeof label === 'string').map(foldSearchText);
    const keywords = Object.values(row.keywords).flatMap(list => [...(list ?? [])]).map(foldSearchText);
    const rank = matchRank(input.folded, { titles, keywords });
    const title = row.labels[locale] ?? Object.values(row.labels).find(label => typeof label === 'string');
    if (rank === null || !title) return;
    ranked.push({ rank, position: (row.last ? LAST_POSITION : DESK_POSITION) + index, hit: { title, href: `${CATALOG_PAGE}/${row.key}`, kind: 'service' as const } });
  });
  ranked.sort((a, b) => a.rank - b.rank || a.position - b.position);
  return ranked.slice(0, Math.max(0, input.limit)).map(item => item.hit);
});

/** The "Ask HR" link of an announcement, as the viewer may follow it. */
export interface AskHrLink {
  readonly title: NavText;
  readonly href: string;
}

/**
 * Where "Questions? Ask HR" leads the viewer: the named Service when they may use it, otherwise
 * the catalogue; `null` for someone who has no catalogue (not linked to a Person, not yet started,
 * or without `huvela.services.for_me`).
 */
export const askHrLink = defineQuery('services.askHrLink', async (ctx, input: { serviceKey?: string | null }): Promise<AskHrLink | null> => {
  const viewer = await viewerOf(ctx);
  const open = await openServices(ctx, viewer);
  const named = input.serviceKey ? open.find(item => item.service.key === input.serviceKey) : undefined;
  if (named) {
    const locale = dataLocale(ctx);
    const label = named.override?.labels[locale];
    return { title: label ?? { key: named.service.labelKey }, href: named.service.route };
  }
  const stage = viewer.stage;
  if (!ctx.can(SERVICES_FOR_ME) || viewer.personId === null || (stage !== 'worker' && stage !== 'former')) return null;
  return { title: { key: `${OFFER_KEY}.ask_hr` }, href: CATALOG_PAGE };
});
