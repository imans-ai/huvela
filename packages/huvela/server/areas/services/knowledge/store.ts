import { and, eq } from 'drizzle-orm';
import { accessContext, profileHolders } from '../../../kernel/access';
import { type AuditChange, recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { listLegalEntities } from '../../../kernel/structure';
import { findDesk } from '../desk/desks';
import { onMemberList } from '../desk/domain/desk';
import { SERVICES_HANDLE } from '../desk/kinds';
import { KNOWLEDGE_WRITE } from './content';
import { servicesArticle as a, servicesArticleEdition as e } from './schema';

export type ArticleRow = typeof a.$inferSelect;
export const articleKind = defineSubjectKind('services_article');
export const missing = () => new HuvelaError('not_found', { message: 'Article not found' });
export const denied = () => new HuvelaError('no_permission', { message: 'Article permission required' });
export const articleWhere = (ctx: OperationContext, ...conditions: Parameters<typeof and>) => and(eq(a.organizationId, ctx.organization.id), ...conditions);
export const editionWhere = (ctx: OperationContext, ...conditions: Parameters<typeof and>) => and(eq(e.organizationId, ctx.organization.id), ...conditions);

export async function findArticle(ctx: OperationContext, key: string, lock = false): Promise<ArticleRow | undefined> {
  const query = ctx.tx.select().from(a).where(articleWhere(ctx, eq(a.key, key)));
  const [row] = lock ? await query.for('update') : await query;
  return row;
}

export async function editionOf(ctx: OperationContext, articleId: Id, locale: string) {
  const [edition] = await ctx.tx.select().from(e).where(editionWhere(ctx, eq(e.articleId, articleId), eq(e.locale, locale)));
  return edition;
}

/** A Desk is not an Organization role: require its profile and any named-member restriction. */
export function deskAccess(ctx: OperationContext) {
  const cache = new Map<Id, ReturnType<typeof agents>>();
  let entities: ReturnType<typeof listLegalEntities> | undefined;
  async function agents(id: Id) {
    const desk = await findDesk(ctx, id);
    entities ??= listLegalEntities(ctx, {});
    const result = new Map<string, Id>();
    for (const entity of await entities) {
      for (const profile of desk.profileKeys) {
        for (const holder of await profileHolders(ctx, { profile, subjects: [{ legalEntityId: entity.id }] })) {
          if (holder.personId && onMemberList({ members: desk.memberPersonIds }, holder.personId)) result.set(holder.userId, holder.personId);
        }
      }
    }
    return { people: new Set(result.values()), viewer: ctx.actor.kind === 'user' ? result.get(ctx.actor.userId) ?? null : null };
  }
  return async (id: Id) => {
    if (!ctx.can(SERVICES_HANDLE) || ctx.actor.kind !== 'user' || (await accessContext(ctx)).stage !== 'worker') {
      return { people: new Set<Id>(), viewer: null };
    }
    let found = cache.get(id);
    if (!found) {
      found = agents(id);
      cache.set(id, found);
    }
    return found;
  };
}

export async function mayWrite(ctx: OperationContext, id: Id): Promise<boolean> {
  return ctx.can(KNOWLEDGE_WRITE) || (await deskAccess(ctx)(id)).viewer !== null;
}

export async function lockArticle(ctx: CommandContext, key: string) {
  const row = await findArticle(ctx, key, true);
  if (!row) throw missing();
  return row;
}

export async function advance(ctx: CommandContext, row: ArticleRow, changes: Partial<typeof a.$inferInsert> = {}): Promise<number> {
  const version = row.version + 1;
  await ctx.tx.update(a).set({ ...changes, version }).where(articleWhere(ctx, eq(a.id, row.id)));
  return version;
}

export async function audit(ctx: CommandContext, action: string, articleId: Id, tags: Record<string, string | number | boolean> = {}, changes: readonly AuditChange[] = []) {
  await recordAuditEvent(ctx, { action: `services.article.${action}`, subject: { kind: articleKind, id: articleId }, changes, ...(Object.keys(tags).length ? { reason: JSON.stringify(tags) } : {}) });
}
