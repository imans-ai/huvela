/**
 * An announcement's content and its immutable versions: the variants are the App Shell's sanitized
 * HTML, sanitized again here on write with the same allow-list (`imansSanitizeRichText`), and their
 * plain text is kept for excerpts. A save whose content is the same as the current version's adds
 * nothing.
 */
import { imansRichTextToPlainText, imansSanitizeRichText } from '@imans/shell/app/utils/richText';
import { and, asc, eq, inArray, max } from 'drizzle-orm';
import type { AuditChange } from '../../../kernel/audit';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { BODY_MAX, type ChangeKind, type Priority, TITLE_MAX, type VariantLocale, type VariantText, isVariantLocale } from './domain/model';
import { refuse } from './errors';
import { intranetPublicationVariant, intranetPublicationVersion } from './schema';

export type VersionRow = typeof intranetPublicationVersion.$inferSelect;
export type VariantRow = typeof intranetPublicationVariant.$inferSelect;
export type ImagePolicy = Pick<VersionRow, 'showsChildren' | 'imageAuthorized' | 'imageAuthorizationReference' | 'imageAuthorizationDocumentId'>;

const emptyImagePolicy: ImagePolicy = {
  showsChildren: false,
  imageAuthorized: false,
  imageAuthorizationReference: null,
  imageAuthorizationDocumentId: null,
};

/** What a version holds, as compared between saves. */
export interface Content {
  readonly category: string;
  readonly priority: Priority;
  readonly authoritativeLocale: VariantLocale;
  readonly audienceVersionId: Id | null;
  readonly variants: readonly VariantText[];
  readonly imagePolicy?: ImagePolicy;
}

/** Checks and sanitizes the variants a form sent; the authoritative one must be among them. */
export function cleanVariants(input: { readonly variants: readonly { readonly locale: string; readonly title: string; readonly bodyHtml: string }[]; readonly authoritativeLocale: string }): {
  variants: VariantText[];
  authoritativeLocale: VariantLocale;
} {
  if (input.variants.length === 0) throw refuse('invalid_input', 'variant_required', ['variants']);
  const seen = new Set<string>();
  const variants: VariantText[] = [];
  input.variants.forEach((item, index) => {
    const locale = item.locale.toLowerCase();
    if (!isVariantLocale(locale)) throw refuse('invalid_input', 'unknown_locale', ['variants', String(index), 'locale']);
    if (seen.has(locale)) throw refuse('invalid_input', 'duplicate_locale', ['variants', String(index), 'locale']);
    seen.add(locale);
    const title = item.title.trim();
    if (title.length === 0) throw refuse('invalid_input', 'title_required', ['variants', String(index), 'title']);
    if (title.length > TITLE_MAX) throw refuse('invalid_input', 'title_too_long', ['variants', String(index), 'title'], { max: TITLE_MAX });
    const bodyHtml = imansSanitizeRichText(item.bodyHtml);
    const text = imansRichTextToPlainText(bodyHtml).trim();
    if (text.length === 0) throw refuse('invalid_input', 'body_required', ['variants', String(index), 'bodyHtml']);
    if (text.length > BODY_MAX) throw refuse('invalid_input', 'body_too_long', ['variants', String(index), 'bodyHtml'], { max: BODY_MAX });
    variants.push({ locale, title, bodyHtml });
  });
  const authoritativeLocale = input.authoritativeLocale.toLowerCase();
  if (!isVariantLocale(authoritativeLocale) || !seen.has(authoritativeLocale)) throw refuse('invalid_input', 'authoritative_variant_missing', ['authoritativeLocale']);
  return { variants: [...variants].sort((a, b) => a.locale.localeCompare(b.locale)), authoritativeLocale };
}

/** The variants of some versions, by version id, in locale order. */
export async function variantsOf(ctx: OperationContext, versionIds: readonly Id[]): Promise<Map<Id, VariantRow[]>> {
  const found = new Map<Id, VariantRow[]>();
  if (versionIds.length === 0) return found;
  const rows = await ctx.tx.select().from(intranetPublicationVariant)
    .where(and(eq(intranetPublicationVariant.organizationId, ctx.organization.id), inArray(intranetPublicationVariant.versionId, [...new Set(versionIds)])))
    .orderBy(asc(intranetPublicationVariant.locale));
  for (const row of rows) found.set(row.versionId, [...(found.get(row.versionId) ?? []), row]);
  return found;
}

export async function findVersion(ctx: OperationContext, id: Id): Promise<VersionRow> {
  const [row] = await ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), eq(intranetPublicationVersion.id, id)));
  if (!row) throw new TypeError(`Publication version ${id} is missing`);
  return row;
}

/** Every version of a Publication, oldest first. */
export async function versionsOf(ctx: OperationContext, publicationId: Id): Promise<VersionRow[]> {
  return ctx.tx.select().from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), eq(intranetPublicationVersion.publicationId, publicationId)))
    .orderBy(asc(intranetPublicationVersion.number));
}

/** Whether a version holds exactly this content. */
export async function sameContent(ctx: OperationContext, version: VersionRow, content: Content): Promise<boolean> {
  const images = content.imagePolicy ?? emptyImagePolicy;
  if (version.showsChildren !== images.showsChildren || version.imageAuthorized !== images.imageAuthorized
    || version.imageAuthorizationReference !== images.imageAuthorizationReference
    || version.imageAuthorizationDocumentId !== images.imageAuthorizationDocumentId) return false;
  if (version.category !== content.category || version.priority !== content.priority || version.authoritativeLocale !== content.authoritativeLocale
    || version.audienceVersionId !== content.audienceVersionId) return false;
  const stored = (await variantsOf(ctx, [version.id])).get(version.id) ?? [];
  if (stored.length !== content.variants.length) return false;
  return content.variants.every((variant) => {
    const twin = stored.find(row => row.locale === variant.locale);
    return twin !== undefined && twin.title === variant.title && twin.bodyHtml === variant.bodyHtml;
  });
}

/**
 * Adds the next version of a Publication with its variants. Returns the audit changes naming the
 * new rows, for the command's own event.
 */
export async function addVersion(
  ctx: CommandContext,
  input: { readonly publicationId: Id; readonly content: Content; readonly changeKind: ChangeKind; readonly changeNote: string | null },
): Promise<{ version: VersionRow; changes: AuditChange[] }> {
  const [{ last } = { last: 0 }] = await ctx.tx.select({ last: max(intranetPublicationVersion.number) }).from(intranetPublicationVersion)
    .where(and(eq(intranetPublicationVersion.organizationId, ctx.organization.id), eq(intranetPublicationVersion.publicationId, input.publicationId)));
  const [version] = await ctx.tx.insert(intranetPublicationVersion).values({
    organizationId: ctx.organization.id,
    publicationId: input.publicationId,
    number: (last ?? 0) + 1,
    changeKind: input.changeKind,
    changeNote: input.changeNote,
    authoritativeLocale: input.content.authoritativeLocale,
    category: input.content.category,
    priority: input.content.priority,
    audienceVersionId: input.content.audienceVersionId,
    ...(input.content.imagePolicy ?? emptyImagePolicy),
  }).returning();
  const variants = await ctx.tx.insert(intranetPublicationVariant).values(input.content.variants.map(variant => ({
    organizationId: ctx.organization.id,
    versionId: version!.id,
    publicationId: input.publicationId,
    locale: variant.locale,
    title: variant.title,
    bodyHtml: variant.bodyHtml,
    bodyText: imansRichTextToPlainText(variant.bodyHtml).trim(),
  }))).returning({ id: intranetPublicationVariant.id });
  return {
    version: version!,
    changes: [
      { table: intranetPublicationVersion, id: version!.id, fields: [{ column: intranetPublicationVersion.number, to: version!.number }, intranetPublicationVersion.changeKind, intranetPublicationVersion.showsChildren, intranetPublicationVersion.imageAuthorized, intranetPublicationVersion.imageAuthorizationReference, intranetPublicationVersion.imageAuthorizationDocumentId] },
      ...variants.map(variant => ({ table: intranetPublicationVariant, id: variant.id, fields: [intranetPublicationVariant.locale, intranetPublicationVariant.title] })),
    ],
  };
}
