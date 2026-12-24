import { and, asc, eq, gt, inArray, isNotNull, sql } from 'drizzle-orm';
import { audienceMatches } from '../../../kernel/audience';
import { MY_ACCEPTANCES_PAGE, myAcceptances } from '../../../kernel/documents';
import { type OperationContext, defineQuery } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { viewerOf } from '../offer/catalog';
import { servicesToday } from '../offer/kinds';
import { SERVICES_HANDLE } from '../desk/kinds';
import { ARTICLE_STAGES, KNOWLEDGE_WRITE, dataLocale } from './content';
import { servicesArticle as a, servicesArticleEdition as e, servicesArticleReviewItem as r, servicesArticleVersion as v } from './schema';
import { type ArticleRow, articleWhere, denied, deskAccess, editionWhere, findArticle, missing } from './store';

const SELF = 'huvela.self.use';
type VersionRow = typeof v.$inferSelect;
type EditionRow = typeof e.$inferSelect;

export interface PublishedArticlesInput {
  readonly locale?: string;
  readonly relationshipId?: Id;
  readonly serviceKey?: string;
  readonly after?: string;
  readonly limit?: number;
}

function localeChoices(ctx: OperationContext, locale?: string) {
  const fallback = dataLocale(ctx.organization.locales[0] ?? 'pt-br');
  const wanted = locale ? dataLocale(locale) : fallback;
  return { wanted, choices: [...new Set([wanted, fallback])] };
}

async function reader(ctx: OperationContext, relationshipId?: Id) {
  const viewer = await viewerOf(ctx, relationshipId ?? null);
  const agent = deskAccess(ctx);
  return {
    ...viewer,
    canSee: async (row: ArticleRow) => {
      if (!ctx.can(SELF) || row.retired || !viewer.stage || !ARTICLE_STAGES.some(stage => stage === viewer.stage && row.stages.includes(stage))) return false;
      if (row.readers === 'managers' && (viewer.stage !== 'worker' || !viewer.manages)) return false;
      if (row.readers === 'desk' && !(await agent(row.deskId)).viewer) return false;
      if (!row.audienceVersionId) return true;
      if (!viewer.personId) return false;
      return audienceMatches(ctx, {
        version: row.audienceVersionId, on: viewer.on,
        ...(viewer.asked ? { relationshipId: viewer.asked } : { personId: viewer.personId }),
      });
    },
  };
}

async function currentEditions(ctx: OperationContext, ids: readonly Id[], choices?: readonly string[]) {
  if (!ids.length) return [];
  return ctx.tx.select({ edition: e, version: v }).from(e).innerJoin(v, and(eq(v.organizationId, e.organizationId), eq(v.id, e.currentId)))
    .where(editionWhere(ctx, inArray(e.articleId, [...ids]), choices ? inArray(e.locale, [...choices]) : undefined));
}

function summary(row: ArticleRow, edition: EditionRow, version: VersionRow, wanted: string) {
  return {
    key: row.key, locale: edition.locale, fallback: edition.locale !== wanted, versionId: version.id, revision: version.revision,
    title: version.content.title, summary: version.content.summary, featured: row.featured, category: row.category,
    lastReviewedAt: version.publishedAt, validUntil: version.validUntil, href: `/huvela/me/help/${row.key}`,
  };
}

async function policyFlags(ctx: OperationContext, id: Id) {
  return ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.articleId, id), isNotNull(r.policyId)));
}

function pendingPolicy(row: ArticleRow, version: VersionRow, flags: Awaited<ReturnType<typeof policyFlags>>) {
  return flags.filter(flag => flag.policyId && row.policyIds.includes(flag.policyId)
    && (flag.occurredAt > version.publishedAt || (flag.occurredAt === version.publishedAt && flag.referenceId > version.id)))
    .sort((first, second) => second.occurredAt.localeCompare(first.occurredAt));
}

async function visible(ctx: OperationContext, input: PublishedArticlesInput, key?: string) {
  const viewer = await reader(ctx, input.relationshipId);
  const locales = localeChoices(ctx, input.locale);
  const rows = await ctx.tx.select().from(a).where(articleWhere(ctx, eq(a.retired, false),
    key ? eq(a.key, key) : undefined,
    input.after ? gt(a.key, input.after) : undefined,
    input.serviceKey ? sql`${a.serviceKeys} @> ${JSON.stringify([input.serviceKey])}::jsonb` : undefined,
  )).orderBy(asc(a.key));
  const allowed: ArticleRow[] = [];
  for (const row of rows) if (await viewer.canSee(row)) allowed.push(row);
  const editions = await currentEditions(ctx, allowed.map(row => row.id), locales.choices);
  const byArticle = new Map<string, (typeof editions)[number]>();
  for (const candidate of editions) {
    if (candidate.version.validUntil && candidate.version.validUntil < viewer.on) continue;
    const { articleId, locale } = candidate.edition;
    if (!byArticle.has(articleId) || locale === locales.wanted) byArticle.set(articleId, candidate);
  }
  return allowed.flatMap((row) => {
    const selected = byArticle.get(row.id);
    return selected ? [{ row, ...selected, summary: summary(row, selected.edition, selected.version, locales.wanted) }] : [];
  });
}

const cap = (limit?: number) => Math.min(100, Math.max(1, limit ?? 30));

/** The Library and the Service form share the same publication and audience lens. */
export const publishedArticles = defineQuery('services.publishedArticles', async (ctx, input: PublishedArticlesInput) =>
  (await visible(ctx, input)).slice(0, cap(input.limit)).map(entry => entry.summary));

export const article = defineQuery('services.article', async (ctx, input: PublishedArticlesInput & { key: string }) => {
  const [entry] = await visible(ctx, input, input.key);
  if (!entry) throw missing();
  const { row, version } = entry;
  const policies = row.policyIds.length ? await myAcceptances(ctx, {}) : null;
  const policyLinks = row.policyIds.flatMap((id) => {
    const request = policies?.pending.find(item => item.policyId === id) ?? policies?.accepted.find(item => item.policyId === id);
    return request ? [{ title: request.title, href: `${MY_ACCEPTANCES_PAGE}?read=${request.id}` }] : [];
  });
  return {
    ...entry.summary,
    html: version.content.html,
    policyChangedAt: pendingPolicy(row, version, await policyFlags(ctx, row.id))[0]?.occurredAt ?? null,
    policyLinks,
  };
});

export async function readableVersion(ctx: OperationContext, input: { key: string; locale: string; versionId: Id }) {
  const [entry] = await visible(ctx, { locale: input.locale }, input.key);
  if (!entry || entry.version.id !== input.versionId) throw missing();
  return entry;
}

export const articles = defineQuery('services.articles', async (ctx, input: { key?: string; after?: string; limit?: number }) => {
  if (!ctx.can(KNOWLEDGE_WRITE) && !ctx.can(SERVICES_HANDLE)) throw denied();
  const agent = deskAccess(ctx);
  const rows = input.key
    ? [await findArticle(ctx, input.key)]
    : await ctx.tx.select().from(a)
        .where(articleWhere(ctx, input.after ? gt(a.key, input.after) : undefined)).orderBy(asc(a.key));
  const allowed: ArticleRow[] = [];
  for (const row of rows) {
    if (row && (ctx.can(KNOWLEDGE_WRITE) || (await agent(row.deskId)).viewer)) allowed.push(row);
    if (allowed.length >= cap(input.limit)) break;
  }
  if (input.key && !allowed.length) throw missing();
  if (!allowed.length) return [];
  const editions = await ctx.tx.select().from(e).where(editionWhere(ctx, inArray(e.articleId, allowed.map(row => row.id)))).orderBy(asc(e.locale));
  const published = new Map((await currentEditions(ctx, allowed.map(row => row.id))).map(item => [item.edition.id, item.version]));
  const on = servicesToday(ctx);
  return Promise.all(allowed.map(async row => ({
    key: row.key, version: row.version, retired: row.retired, readers: row.readers, stages: row.stages, featured: row.featured,
    category: row.category, serviceKeys: row.serviceKeys, policyIds: row.policyIds,
    canPublish: (await agent(row.deskId)).viewer !== null,
    published: editions.some(edition => edition.articleId === row.id && edition.currentId !== null),
    editions: editions.filter(edition => edition.articleId === row.id).map((edition) => {
      const current = published.get(edition.id);
      const content = edition.draft ?? current?.content;
      const expired = Boolean(current?.validUntil && current.validUntil < on);
      return {
        locale: edition.locale,
        state: edition.submitted ? 'in_review' : edition.draft ? 'draft' : expired ? 'expired' : 'published',
        title: content?.title ?? '', summary: content?.summary ?? '',
        body: input.key ? content?.body ?? '' : '',
        changeNote: input.key ? content?.changeNote ?? '' : '',
        keywords: input.key ? content?.keywords ?? [] : [],
        reviewBy: current?.reviewBy ?? null, validUntil: current?.validUntil ?? null,
      };
    }),
  })));
});

export const reviewItems = defineQuery('services.reviewItems', async (ctx, _input: Record<string, never>) => {
  const agent = deskAccess(ctx);
  const rows = await ctx.tx.select().from(a).where(articleWhere(ctx, eq(a.retired, false))).orderBy(asc(a.key));
  const allowed: ArticleRow[] = [];
  for (const row of rows) if ((await agent(row.deskId)).viewer) allowed.push(row);
  const editions = await currentEditions(ctx, allowed.map(row => row.id));
  const on = servicesToday(ctx);
  const items: { key: string; locale: string; reason: 'review_due' | 'policy_changed' | 'feedback'; on: string; title: string }[] = [];
  for (const row of allowed) {
    const flags = await ctx.tx.select().from(r).where(and(eq(r.organizationId, ctx.organization.id), eq(r.articleId, row.id)));
    for (const { edition, version } of editions.filter(item => item.edition.articleId === row.id)) {
      const item = { key: row.key, locale: edition.locale, title: version.content.title };
      if (version.reviewBy < on && (!version.validUntil || version.validUntil >= on)) items.push({ ...item, reason: 'review_due', on: version.reviewBy });
      const policy = pendingPolicy(row, version, flags)[0];
      if (policy) items.push({ ...item, reason: 'policy_changed', on: policy.occurredAt });
      const feedback = flags.find(flag => flag.policyId === null && flag.referenceId === version.id);
      if (feedback) items.push({ ...item, reason: 'feedback', on: feedback.occurredAt });
    }
  }
  return items;
});

export const searchArticles = defineQuery('services.searchArticles', async (ctx, input: { folded: string; limit: number }) => {
  const words = input.folded.split(/\s+/);
  const matches = (text: string) => words.every(word => text.split(/[^\p{L}\p{N}]+/u).some(part => part.startsWith(word)));
  return (await visible(ctx, {})).flatMap(({ summary: view, version }) => {
    const rank = matches(version.searchTitle) ? 0 : matches(`${version.searchTitle} ${version.searchText}`) ? 1 : null;
    return rank === null ? [] : [{ title: view.title, href: view.href, kind: 'article', rank }];
  }).sort((left, right) => left.rank - right.rank).slice(0, input.limit).map(({ title, href, kind }) => ({ title, href, kind }));
});
