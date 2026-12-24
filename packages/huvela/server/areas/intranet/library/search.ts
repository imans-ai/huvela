import { and, eq, inArray, isNotNull, sql } from 'drizzle-orm';
import { defineQuery } from '../../../kernel/http';
import { foldSearchText } from '../../../kernel/nav';
import { INTRANET_VIEW } from '../publications/kinds';
import { intranetPublication, intranetPublicationVariant } from '../publications/schema';
import { canSee, openSpaces, readerOf } from '../publications/visibility';
import { libraryOpen } from './access';
import { visibleLibraryItems } from './queries';
import { intranetLibraryRevision } from './schema';

export type LibrarySearchGroup = 'publications' | 'spaces' | 'events' | 'library_items';
const contains = (text: string, folded: string) => foldSearchText(text).includes(folded);

/** Search only current text. This does not build cards, mint links, or search attachments. */
export const intranetSearchHits = defineQuery('intranet.searchHits', async (ctx, { group, folded, limit }: { group: LibrarySearchGroup; folded: string; limit: number }) => {
  if (!ctx.can(INTRANET_VIEW) || !folded || limit < 1) return [];
  const reader = await readerOf(ctx);
  if (group === 'library_items') {
    if (!libraryOpen(ctx, reader)) return [];
    const { items } = await visibleLibraryItems(ctx);
    if (!items.length) return [];
    const hits = await ctx.tx.select({ id: intranetLibraryRevision.id }).from(intranetLibraryRevision).where(and(
      eq(intranetLibraryRevision.organizationId, ctx.organization.id), inArray(intranetLibraryRevision.id, items.map(({ revision }) => revision.id)),
      sql`(to_tsvector('simple', ${intranetLibraryRevision.searchText}) @@ plainto_tsquery('simple', ${folded}) OR strpos(${intranetLibraryRevision.searchText}, ${folded}) > 0)`,
    ));
    const ids = new Set(hits.map(({ id }) => id));
    return items.filter(({ revision }) => ids.has(revision.id)).slice(0, limit).map(({ row, revision }) => ({
      title: (revision.variants.find(variant => contains(`${variant.title} ${variant.summary}`, folded)) ?? revision.variants[0]!).title,
      href: `/huvela/library/${row.id}`, kind: row.kind,
    }));
  }
  const spaces = await openSpaces(ctx, reader);
  if (group === 'spaces') {
    return [...spaces.values()].filter(space => space.state !== 'archived' && contains(`${space.name} ${space.description ?? ''}`, folded))
      .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)).slice(0, limit)
      .map(space => ({ title: space.name, href: `/huvela/spaces/${space.id}`, kind: 'space' }));
  }
  if (spaces.size === 0 || (group === 'events' && reader.viewer.stage !== 'worker')) return [];
  const rows = await ctx.tx.select({ row: intranetPublication, variant: intranetPublicationVariant }).from(intranetPublication)
    .innerJoin(intranetPublicationVariant, and(eq(intranetPublicationVariant.organizationId, intranetPublication.organizationId), eq(intranetPublicationVariant.versionId, intranetPublication.publishedVersionId)))
    .where(and(eq(intranetPublication.organizationId, ctx.organization.id), inArray(intranetPublication.spaceId, [...spaces.keys()]),
      eq(intranetPublication.lifecycle, 'published'), isNotNull(intranetPublication.publishedVersionId),
      inArray(intranetPublication.kind, group === 'events' ? ['event'] : ['post', 'announcement']),
    )).orderBy(intranetPublication.id, intranetPublicationVariant.locale);
  const result = [];
  const seen = new Set<string>();
  for (const { row, variant } of rows) {
    const space = spaces.get(row.spaceId);
    if (!space || seen.has(row.id) || !contains(`${variant.title} ${variant.bodyText}`, folded)) continue;
    if (!(await canSee(ctx, reader, row, { official: row.kind === 'announcement', space })).visible) continue;
    seen.add(row.id);
    result.push({ title: variant.title, href: `/huvela/${row.kind === 'event' ? 'events' : 'feed'}/${row.id}`, kind: row.kind });
    if (result.length >= limit) break;
  }
  return result;
});
