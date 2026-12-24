import { eq, isNotNull } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext } from '../../../kernel/access';
import { defineAudience } from '../../../kernel/audience';
import { acceptanceStates } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import { defineCommand } from '../../../kernel/http';
import { Id } from '../../../kernel/ids';
import { foldSearchText } from '../../../kernel/nav';
import { defineEventType, publish } from '../../../kernel/outbox';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { deskByKey } from '../desk/desks';
import { SERVICES_HANDLE } from '../desk/kinds';
import { ARTICLE_READERS, ARTICLE_STAGES, type ArticleStage, type ArticleText, KNOWLEDGE_WRITE, articleKey, checkText, dataLocale, invalid } from './content';
import { servicesArticle as a, servicesArticleEdition as e, servicesArticleVersion as v } from './schema';
import { advance, articleKind, audit, denied, deskAccess, editionOf, editionWhere, findArticle, lockArticle, mayWrite } from './store';

export const articlePublished = defineEventType('services.article.published.v1', z.object({ articleId: Id.schema, versionId: Id.schema, locale: z.string() }));
export const articleRetired = defineEventType('services.article.retired.v1', z.object({ articleId: Id.schema }));

interface EditionRef { readonly key: string; readonly locale: string }
export interface SaveArticleDraftInput extends EditionRef, ArticleText { readonly desk?: string }
export interface ArticleSettings {
  readonly key: string;
  readonly desk?: string;
  readonly stewardId?: Id | null;
  readonly category?: string | null;
  readonly readers?: (typeof ARTICLE_READERS)[number];
  readonly stages?: readonly ArticleStage[];
  readonly serviceKeys?: readonly string[];
  readonly policyIds?: readonly Id[];
  readonly featured?: boolean;
  readonly audience?: unknown;
}

export const saveArticleDraft = defineCommand('services.saveArticleDraft', async (ctx, input: SaveArticleDraftInput) => {
  if (ctx.actor.kind !== 'user' || (!ctx.can(KNOWLEDGE_WRITE) && !ctx.can(SERVICES_HANDLE))) throw denied();
  const key = articleKey(input.key);
  const locale = dataLocale(input.locale);
  const { text, emailWarning } = checkText(input);
  const organizationId = ctx.organization.id;
  let row = await findArticle(ctx, key, true);
  if (!row) {
    const desk = input.desk ? await deskByKey(ctx, input.desk) : null;
    if (!desk) invalid('desk', 'desk');
    if (!await mayWrite(ctx, desk.id)) throw denied();
    ctx.expectVersion(0);
    const [created] = await ctx.tx.insert(a).values({ organizationId, key, deskId: desk.id }).onConflictDoNothing().returning();
    if (!created) invalid('key_taken', 'key');
    row = created;
  }
  else {
    if (!await mayWrite(ctx, row.deskId)) throw denied();
    ctx.expectVersion(row.version);
  }
  if (row.retired) invalid('retired');
  const draft = { ...text, author: ctx.actor.userId, authorPersonId: (await accessContext(ctx)).personId };
  const [edition] = await ctx.tx.insert(e).values({ organizationId, articleId: row.id, locale, draft })
    .onConflictDoUpdate({ target: [e.organizationId, e.articleId, e.locale], set: { draft, submitted: false } }).returning({ id: e.id });
  const version = await advance(ctx, row);
  await audit(ctx, 'draft_saved', row.id, { locale, emailWarning }, [{ table: e, id: edition!.id, fields: [e.draft, e.submitted] }]);
  return { key, locale, version, emailWarning };
});

export const submitArticleForReview = defineCommand('services.submitArticleForReview', async (ctx, input: EditionRef) => {
  const row = await lockArticle(ctx, input.key);
  if (!await mayWrite(ctx, row.deskId)) throw denied();
  ctx.expectVersion(row.version);
  const locale = dataLocale(input.locale);
  const edition = await editionOf(ctx, row.id, locale);
  if (row.retired || !edition?.draft?.body || edition.submitted) invalid('draft_required');
  await ctx.tx.update(e).set({ submitted: true }).where(editionWhere(ctx, eq(e.id, edition.id)));
  const version = await advance(ctx, row);
  await audit(ctx, 'submitted', row.id, { locale }, [{ table: e, id: edition.id, fields: [e.submitted] }]);
  return { key: row.key, locale, version };
});

export const publishArticle = defineCommand('services.publishArticle', async (ctx, input: EditionRef & { reviewBy: LocalDate; validUntil?: LocalDate | null }) => {
  const row = await lockArticle(ctx, input.key);
  const { viewer, people: agents } = await deskAccess(ctx)(row.deskId);
  if (!viewer || ctx.actor.kind !== 'user') throw denied();
  ctx.expectVersion(row.version);
  const locale = dataLocale(input.locale);
  const edition = await editionOf(ctx, row.id, locale);
  if (row.retired || !edition?.submitted || !edition.draft) invalid('review_required');
  const sameAuthor = edition.draft.author === ctx.actor.userId || edition.draft.authorPersonId === viewer;
  if (sameAuthor && agents.size !== 1) invalid('second_person');
  const reviewBy = LocalDate.parse(input.reviewBy);
  const validUntil = input.validUntil ? LocalDate.parse(input.validUntil) : null;
  if (validUntil && validUntil < reviewBy) invalid('validity', 'validUntil');
  const organizationId = ctx.organization.id;
  const content = edition.draft;
  const [published] = await ctx.tx.insert(v).values({
    organizationId, editionId: edition.id, revision: edition.revision + 1, content, reviewBy, validUntil,
    publishedBy: ctx.actor.userId, publishedAt: ctx.clock.now(),
    searchTitle: foldSearchText([content.title, ...(content.keywords ?? [])].join(' ')),
    searchText: foldSearchText(`${content.summary} ${content.body}`),
  }).returning();
  const versionId = published!.id;
  await ctx.tx.update(e).set({ currentId: versionId, revision: published!.revision, draft: null, submitted: false }).where(editionWhere(ctx, eq(e.id, edition.id)));
  const version = await advance(ctx, row);
  await audit(ctx, 'published', row.id, { locale, versionId, soleAgent: sameAuthor }, [
    { table: v, id: versionId, fields: [v.revision] },
    { table: e, id: edition.id, fields: [e.currentId, e.revision, e.draft, e.submitted] },
  ]);
  await publish(ctx, articlePublished, { subject: { kind: articleKind, id: row.id }, data: { articleId: row.id, locale, versionId } });
  return { key: row.key, locale, version, versionId };
});

export const setArticleSettings = defineCommand('services.setArticleSettings', async (ctx, input: ArticleSettings) => {
  const row = await lockArticle(ctx, input.key);
  if (!await mayWrite(ctx, row.deskId)) throw denied();
  ctx.expectVersion(row.version);
  if (row.retired) invalid('retired');
  const [live] = await ctx.tx.select({ id: e.id }).from(e).where(editionWhere(ctx, eq(e.articleId, row.id), isNotNull(e.currentId))).limit(1);
  if (live && !(await deskAccess(ctx)(row.deskId)).viewer) throw denied();
  if (input.readers && !ARTICLE_READERS.includes(input.readers)) invalid('readers', 'readers');
  if (input.stages && (!input.stages.length || input.stages.some(stage => !ARTICLE_STAGES.includes(stage)))) invalid('stages', 'stages');
  if (input.serviceKeys && (input.serviceKeys.length > 30 || input.serviceKeys.some(key => !/^[a-z][a-z0-9-]*\.[a-z0-9_]+$/.test(key)))) invalid('services', 'serviceKeys');
  if (input.policyIds && (input.policyIds.length > 30 || input.policyIds.some(id => !Id.schema.safeParse(id).success))) invalid('policies', 'policyIds');
  for (const policyId of new Set(input.policyIds)) {
    try {
      await acceptanceStates(ctx, { policyId, personIds: [] });
    }
    catch (error) {
      if (error instanceof HuvelaError && error.code === 'not_found') invalid('policies', 'policyIds');
      throw error;
    }
  }
  if (input.category && !/^[a-z][a-z0-9_]{0,79}$/.test(input.category)) invalid('category', 'category');
  if (input.stewardId && !(await people(ctx).displayNames(ctx, { personIds: [input.stewardId], purpose: 'everyday' })).has(input.stewardId)) invalid('steward', 'stewardId');
  let deskId = row.deskId;
  if (input.desk !== undefined) {
    const desk = await deskByKey(ctx, input.desk);
    if (!desk) invalid('desk', 'desk');
    if (live ? !(await deskAccess(ctx)(desk.id)).viewer : !await mayWrite(ctx, desk.id)) throw denied();
    deskId = desk.id;
  }
  const audienceVersionId = input.audience === undefined
    ? row.audienceVersionId
    : input.audience === null
      ? null
      : (await defineAudience(ctx, { definition: input.audience, owner: 'services' })).version;
  const version = await advance(ctx, row, {
    deskId, audienceVersionId,
    stewardId: input.stewardId === undefined ? row.stewardId : input.stewardId,
    category: input.category === undefined ? row.category : input.category,
    readers: input.readers ?? row.readers, stages: input.stages ? [...new Set(input.stages)] : row.stages,
    serviceKeys: input.serviceKeys ? [...new Set(input.serviceKeys)] : row.serviceKeys,
    policyIds: input.policyIds ? [...new Set(input.policyIds)] : row.policyIds,
    featured: input.featured ?? row.featured,
  });
  await audit(ctx, 'settings_saved', row.id, { version });
  return { key: row.key, version };
});

export const retireArticle = defineCommand('services.retireArticle', async (ctx, input: { key: string }) => {
  const row = await lockArticle(ctx, input.key);
  if (!await mayWrite(ctx, row.deskId)) throw denied();
  ctx.expectVersion(row.version);
  if (row.retired) invalid('retired');
  const version = await advance(ctx, row, { retired: true });
  await audit(ctx, 'retired', row.id);
  await publish(ctx, articleRetired, { subject: { kind: articleKind, id: row.id }, data: { articleId: row.id } });
  return { key: row.key, version };
});
