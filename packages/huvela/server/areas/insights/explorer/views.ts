import { and, asc, eq, inArray, isNull, or } from 'drizzle-orm';
import { z } from 'zod';
import { accessContext, activeProfileKeys } from '../../../kernel/access';
import { definition } from '../../../kernel/analytics';
import { recordAuditEvent } from '../../../kernel/audit';
import { HuvelaError } from '../../../kernel/errors';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { Id, defineSubjectKind } from '../../../kernel/ids';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { defineWorkKind, schedule } from '../../../kernel/scheduler';
import { type Exploration, type ExplorerQuery, SHARE, evaluateExploration, explorationPlan, refuse, requirePermission } from './explore';
import { insightsPinboard, insightsPinboardItem, insightsView, insightsViewShare } from './schema';

export const savedViewKind = defineSubjectKind('insights_view');
export const pinboardKind = defineSubjectKind('insights_pinboard');
export const expireSavedViewWork = defineWorkKind('insights.expireSavedView', z.object({ id: Id.schema }));

export type ShareTarget = { readonly kind: 'person'; readonly target: Id } | { readonly kind: 'profile'; readonly target: string };
type ViewRow = typeof insightsView.$inferSelect;
type PinboardRow = typeof insightsPinboard.$inferSelect;

function user(ctx: OperationContext): string {
  requirePermission(ctx);
  const id = ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId;
  if (!id) throw new HuvelaError('no_access');
  return id;
}

function titleOf(title: string): string {
  const clean = title.trim();
  if (!clean || clean.length > 120) throw refuse('title');
  return clean;
}

function activeViews(ctx: OperationContext) {
  return and(eq(insightsView.organizationId, ctx.organization.id), isNull(insightsView.deletedAt));
}

async function visibleRows(ctx: OperationContext, ids?: readonly Id[]): Promise<ViewRow[]> {
  const owner = user(ctx);
  if (ids?.length === 0) return [];
  const { personId } = await accessContext(ctx);
  const profiles = await activeProfileKeys(ctx);
  const memberships = [
    ...(personId ? [and(eq(insightsViewShare.kind, 'person'), eq(insightsViewShare.target, personId))] : []),
    ...(profiles.length ? [and(eq(insightsViewShare.kind, 'profile'), inArray(insightsViewShare.target, profiles))] : []),
  ];
  const shared = ctx.tx.select({ id: insightsViewShare.viewId }).from(insightsViewShare)
    .where(and(eq(insightsViewShare.organizationId, ctx.organization.id), or(...memberships)));
  return ctx.tx.select().from(insightsView).where(and(activeViews(ctx), ids ? inArray(insightsView.id, ids) : undefined,
    or(eq(insightsView.owner, owner), memberships.length ? inArray(insightsView.id, shared) : undefined)))
    .orderBy(asc(insightsView.title), asc(insightsView.id));
}

async function lockOwnedView(ctx: OperationContext, id: Id): Promise<ViewRow> {
  const owner = user(ctx);
  const [row] = await ctx.tx.select().from(insightsView)
    .where(and(activeViews(ctx), eq(insightsView.id, id), eq(insightsView.owner, owner))).for('update');
  if (!row) throw new HuvelaError('not_found');
  return row;
}

async function definitionState(ctx: OperationContext, row: ViewRow) {
  const entries: [string, number][] = [];
  let needsReview = false;
  try {
    for (const metric of row.query.metrics) {
      const latest = await definition(ctx, { metric });
      const pinned = row.definitions[metric];
      if (pinned === undefined || !latest.versions.some(({ version }) => version === pinned)) return { state: 'broken', definitions: row.definitions } as const;
      if (latest.versions.some(({ version, change }) => version > pinned && change === 'breaking')) needsReview = true;
      entries.push([metric, latest.version]);
    }
  }
  catch (error) {
    if (!HuvelaError.is(error, 'not_found')) throw error;
    return { state: 'broken', definitions: row.definitions } as const;
  }
  return { state: needsReview ? 'needs_review' as const : 'ok' as const, definitions: Object.fromEntries(entries) };
}

async function summary(ctx: OperationContext, row: ViewRow) {
  const { state, definitions } = await definitionState(ctx, row);
  return { id: row.id, title: row.title, version: row.version, owned: row.owner === user(ctx), state, definitions };
}

export const saveView = defineCommand('insights.saveView', async (ctx, input: { id?: Id; title: string; query: ExplorerQuery }) => {
  const owner = user(ctx);
  const existing = input.id ? await lockOwnedView(ctx, input.id) : null;
  ctx.expectVersion(existing?.version ?? 0);
  if (existing && (await definitionState(ctx, existing)).state === 'needs_review') throw refuse('confirm_first');
  const { query, versions } = explorationPlan(input.query);
  const fields = { title: titleOf(input.title), query, definitions: versions, version: (existing?.version ?? 0) + 1 };
  const [row] = existing
    ? await ctx.tx.update(insightsView).set(fields).where(and(activeViews(ctx), eq(insightsView.id, existing.id))).returning()
    : await ctx.tx.insert(insightsView).values({ ...fields, owner, organizationId: ctx.organization.id }).returning();
  await recordAuditEvent(ctx, {
    action: existing ? 'insights.view.updated' : 'insights.view.created', subject: { kind: savedViewKind, id: row!.id },
    changes: [{ table: insightsView, id: row!.id, fields: [insightsView.version] }],
  });
  return summary(ctx, row!);
});

export const shareView = defineCommand('insights.shareView', async (ctx, input: { id: Id; targets: readonly ShareTarget[] }) => {
  requirePermission(ctx, SHARE);
  const row = await lockOwnedView(ctx, input.id);
  ctx.expectVersion(row.version);
  if (input.targets.length > 50) throw refuse('share_targets');
  const unique = new Map<string, ShareTarget>();
  for (const target of input.targets) {
    if (target.kind === 'person' ? !Id.schema.safeParse(target.target).success : !/^[\w.-]{1,150}$/.test(target.target)) throw refuse('share_targets');
    unique.set(`${target.kind}:${target.target}`, target);
  }
  const where = and(eq(insightsViewShare.organizationId, ctx.organization.id), eq(insightsViewShare.viewId, row.id));
  const removed = await ctx.tx.delete(insightsViewShare).where(where).returning({ id: insightsViewShare.id });
  const added = unique.size
    ? await ctx.tx.insert(insightsViewShare).values([...unique.values()].map(target => ({
        ...target, viewId: row.id, organizationId: ctx.organization.id,
      }))).returning({ id: insightsViewShare.id })
    : [];
  const version = row.version + 1;
  await ctx.tx.update(insightsView).set({ version }).where(and(activeViews(ctx), eq(insightsView.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'insights.view.shared', subject: { kind: savedViewKind, id: row.id },
    changes: [{ table: insightsView, id: row.id, fields: [insightsView.version] },
      ...[...removed, ...added].map(({ id }) => ({ table: insightsViewShare, id, fields: [insightsViewShare.target] }))],
  });
  return { id: row.id, version };
});

export const deleteView = defineCommand('insights.deleteView', async (ctx, input: { id: Id }) => {
  const row = await lockOwnedView(ctx, input.id);
  ctx.expectVersion(row.version);
  const deletedAt = ctx.clock.now();
  await ctx.tx.update(insightsView).set({ deletedAt, version: row.version + 1 }).where(and(activeViews(ctx), eq(insightsView.id, row.id)));
  const subject = { kind: savedViewKind, id: row.id };
  const { date, time } = Instant.inZone(deletedAt, TimeZone.utc);
  await schedule(ctx, expireSavedViewWork, { subject, key: `view:${row.id}`, due: Instant.fromLocal(LocalDate.addMonths(date, 12), time, TimeZone.utc), payload: { id: row.id } });
  await recordAuditEvent(ctx, { action: 'insights.view.deleted', subject, changes: [{ table: insightsView, id: row.id, fields: [insightsView.deletedAt] }] });
  return { id: row.id };
});

export const expireSavedView = defineCommand('insights.expireSavedView', async (ctx, { id }: { id: Id }) => {
  const where = and(eq(insightsView.organizationId, ctx.organization.id), eq(insightsView.id, id));
  const [row] = await ctx.tx.select().from(insightsView).where(where).for('update');
  if (row?.deletedAt) {
    const { date, time } = Instant.inZone(row.deletedAt, TimeZone.utc);
    const deadline = Instant.fromLocal(LocalDate.addMonths(date, 12), time, TimeZone.utc);
    if (!Instant.isAfter(deadline, ctx.clock.now())) await ctx.tx.delete(insightsView).where(where);
  }
  await recordAuditEvent(ctx, { action: 'insights.view.retention_checked', subject: { kind: savedViewKind, id } });
});

export const confirmDefinitionChange = defineCommand('insights.confirmDefinitionChange', async (ctx, input: { id: Id; definitions: Readonly<Record<string, number>> }) => {
  const row = await lockOwnedView(ctx, input.id);
  ctx.expectVersion(row.version);
  const review = await definitionState(ctx, row);
  if (review.state !== 'needs_review' || Object.keys(input.definitions).length !== row.query.metrics.length
    || row.query.metrics.some(metric => input.definitions[metric] !== review.definitions[metric])) throw refuse('confirm_first');
  explorationPlan(row.query);
  const version = row.version + 1;
  await ctx.tx.update(insightsView).set({ definitions: review.definitions, version }).where(and(activeViews(ctx), eq(insightsView.id, row.id)));
  await recordAuditEvent(ctx, {
    action: 'insights.view.definition_confirmed', subject: { kind: savedViewKind, id: row.id },
    changes: [{ table: insightsView, id: row.id, fields: [insightsView.definitions, insightsView.version] }],
  });
  return summary(ctx, { ...row, definitions: review.definitions, version });
});

export const views = defineQuery('insights.views', async (ctx, _input: Record<string, never>) => {
  const owner = user(ctx);
  const boards = await ctx.tx.select().from(insightsPinboard).where(and(eq(insightsPinboard.organizationId, ctx.organization.id), eq(insightsPinboard.owner, owner)))
    .orderBy(asc(insightsPinboard.title), asc(insightsPinboard.id));
  return { views: await Promise.all((await visibleRows(ctx)).map(row => summary(ctx, row))), pinboards: boards.map(boardSummary) };
});

export const view = defineQuery('insights.view', async (ctx, id: Id) => {
  const [row] = await visibleRows(ctx, [id]);
  if (!row) throw new HuvelaError('not_found');
  const item = await summary(ctx, row);
  const shares = item.owned && ctx.can(SHARE)
    ? await ctx.tx.select({ kind: insightsViewShare.kind, target: insightsViewShare.target }).from(insightsViewShare)
        .where(and(eq(insightsViewShare.organizationId, ctx.organization.id), eq(insightsViewShare.viewId, id)))
    : [];
  let evaluation: Exploration | null = null;
  let errorKey: string | null = null;
  if (item.state === 'ok') {
    try {
      evaluation = await evaluateExploration(ctx, row.query);
    }
    catch (error) {
      if (!HuvelaError.is(error)) throw error;
      errorKey = error.i18nKey;
    }
  }
  return { ...item, query: row.query, pinnedDefinitions: row.definitions, shares, evaluation, errorKey };
});

/** Schedules need the current owner-confirmed parameters without evaluating the saved dates. */
export const scheduledView = defineQuery('insights.scheduledView', async (ctx, id: Id) => {
  const [row] = await visibleRows(ctx, [id]);
  if (!row) throw new HuvelaError('not_found');
  return { ...await summary(ctx, row), query: row.query };
});

function boardSummary({ id, title, version }: PinboardRow) {
  return { id, title, version };
}

export const savePinboard = defineCommand('insights.savePinboard', async (ctx, input: { id?: Id; title: string; viewIds: readonly Id[] }) => {
  const owner = user(ctx);
  const title = titleOf(input.title);
  if (input.viewIds.length > 30 || new Set(input.viewIds).size !== input.viewIds.length) throw refuse('pinboard_items');
  if ((await visibleRows(ctx, input.viewIds)).length !== input.viewIds.length) throw new HuvelaError('not_found');
  const where = and(eq(insightsPinboard.organizationId, ctx.organization.id), eq(insightsPinboard.owner, owner), input.id ? eq(insightsPinboard.id, input.id) : undefined);
  const [old] = input.id ? await ctx.tx.select().from(insightsPinboard).where(where).for('update') : [];
  if (input.id && !old) throw new HuvelaError('not_found');
  ctx.expectVersion(old?.version ?? 0);
  const [row] = old
    ? await ctx.tx.update(insightsPinboard).set({ title, version: old.version + 1 }).where(where).returning()
    : await ctx.tx.insert(insightsPinboard).values({ title, owner, version: 1, organizationId: ctx.organization.id }).returning();
  const id = row!.id;
  const removed = await ctx.tx.delete(insightsPinboardItem).where(and(eq(insightsPinboardItem.organizationId, ctx.organization.id), eq(insightsPinboardItem.pinboardId, id))).returning({ id: insightsPinboardItem.id });
  const added = input.viewIds.length
    ? await ctx.tx.insert(insightsPinboardItem).values(input.viewIds.map((viewId, position) => ({
        viewId, position, pinboardId: id, organizationId: ctx.organization.id,
      }))).returning({ id: insightsPinboardItem.id })
    : [];
  await recordAuditEvent(ctx, {
    action: old ? 'insights.pinboard.updated' : 'insights.pinboard.created', subject: { kind: pinboardKind, id },
    changes: [{ table: insightsPinboard, id, fields: [insightsPinboard.version] },
      ...[...removed, ...added].map(({ id }) => ({ table: insightsPinboardItem, id, fields: [insightsPinboardItem.position] }))],
  });
  return boardSummary(row!);
});

export const pinboard = defineQuery('insights.pinboard', async (ctx, id: Id) => {
  const owner = user(ctx);
  const [row] = await ctx.tx.select().from(insightsPinboard)
    .where(and(eq(insightsPinboard.organizationId, ctx.organization.id), eq(insightsPinboard.owner, owner), eq(insightsPinboard.id, id)));
  if (!row) throw new HuvelaError('not_found');
  const items = await ctx.tx.select({ id: insightsPinboardItem.viewId }).from(insightsPinboardItem)
    .where(and(eq(insightsPinboardItem.organizationId, ctx.organization.id), eq(insightsPinboardItem.pinboardId, id))).orderBy(asc(insightsPinboardItem.position));
  const rows = new Map((await visibleRows(ctx, items.map(({ id }) => id))).map(row => [row.id, row]));
  return { ...boardSummary(row), views: await Promise.all(items.flatMap(({ id }) => {
    const row = rows.get(id);
    return row ? [summary(ctx, row)] : [];
  })) };
});
