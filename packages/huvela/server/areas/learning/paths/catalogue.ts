import { and, desc, eq } from 'drizzle-orm';
import type { z } from 'zod';
import { recordAuditEvent } from '../../../kernel/audit';
import { type OperationContext, defineCommand, defineQuery } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { absent, learningManage, learningView, refuse, requireLearning } from '../catalogue/access';
import { policiesOn } from '../certifications/policies';
import { dateOf, validateTarget } from '../delivery/assignments';
import { savePathInput } from './model';
import { learningPathEnrolment as e, learningPath as p, learningPathVersion as v } from './schema';

export const pathKind = defineSubjectKind('learning_path');
const scope = (ctx: OperationContext, id: Id) => and(eq(p.organizationId, ctx.organization.id), eq(p.id, id));

export function pathVersions(ctx: OperationContext, pathId?: Id) {
  return ctx.tx.selectDistinctOn([v.pathId]).from(v)
    .where(and(eq(v.organizationId, ctx.organization.id), pathId ? eq(v.pathId, pathId) : undefined))
    .orderBy(v.pathId, desc(v.number));
}

export async function publishedPath(ctx: OperationContext, pathId: Id) {
  const [version] = await pathVersions(ctx, pathId);
  if (version) return version;
  const [path] = await ctx.tx.select({ id: p.id }).from(p).where(scope(ctx, pathId));
  if (!path) absent('learning_path');
  return refuse('learning_path_not_published');
}

export async function assignedPathTitle(ctx: OperationContext, assignmentId: Id) {
  const [row] = await ctx.tx.select({ definition: v.definition }).from(e)
    .innerJoin(v, and(eq(v.organizationId, e.organizationId), eq(v.id, e.pathVersionId)))
    .where(and(eq(e.organizationId, ctx.organization.id), eq(e.assignmentId, assignmentId)));
  return row?.definition.title ?? null;
}

export const savePath = defineCommand('learning.savePath', async (ctx, input: z.input<typeof savePathInput>) => {
  requireLearning(ctx, learningManage);
  const { id, code, definition } = savePathInput.parse(input);
  if (new Set(definition.steps.map(step => step.key)).size !== definition.steps.length
    || new Set(definition.steps.map(step => `${step.target.kind}:${step.target.id}`)).size !== definition.steps.length) refuse('learning_path_duplicate_step', 'invalid_input');
  const [previous] = id ? await ctx.tx.select().from(p).where(scope(ctx, id)).for('update') : [];
  if (id && !previous) absent('learning_path');
  if (previous) {
    ctx.expectVersion(previous.version);
    if (previous.code !== code) refuse('learning_path_code_fixed');
  }
  const [row] = previous
    ? await ctx.tx.update(p).set({ draft: definition, version: previous.version + 1 }).where(scope(ctx, previous.id)).returning()
    : await ctx.tx.insert(p).values({ organizationId: ctx.organization.id, code, draft: definition }).onConflictDoNothing().returning();
  if (!row) refuse('learning_path_code_taken', 'invalid_input');
  await recordAuditEvent(ctx, { action: 'learning.path.saved', subject: { kind: pathKind, id: row.id } });
  return row;
});

export const publishPathVersion = defineCommand('learning.publishPathVersion', async (ctx, { pathId }: { pathId: Id }) => {
  requireLearning(ctx, learningManage);
  const [path] = await ctx.tx.select().from(p).where(scope(ctx, pathId)).for('update');
  if (!path) absent('learning_path');
  ctx.expectVersion(path.version);
  if (!path.draft) refuse('no_publishable_draft');
  for (const step of path.draft.steps) await validateTarget(ctx, step.target);
  const [previous] = await pathVersions(ctx, pathId);
  const [row] = await ctx.tx.insert(v).values({ organizationId: ctx.organization.id, pathId, number: (previous?.number ?? 0) + 1, definition: path.draft }).returning();
  await ctx.tx.update(p).set({ draft: null, version: path.version + 1 }).where(scope(ctx, pathId));
  await recordAuditEvent(ctx, { action: 'learning.path.published', subject: { kind: pathKind, id: pathId },
    changes: [{ table: v, id: row!.id, fields: [v.number, v.definition] }] });
  return row!;
});

export const paths = defineQuery('learning.paths', async (ctx) => {
  requireLearning(ctx, learningView);
  const versions = new Map((await pathVersions(ctx)).map(row => [row.pathId, row]));
  const rows = await ctx.tx.select().from(p).where(eq(p.organizationId, ctx.organization.id)).orderBy(p.code);
  const manage = ctx.can(learningManage);
  return rows.flatMap((row) => {
    const published = versions.get(row.id) ?? null;
    return published || manage ? [{ ...row, draft: manage ? row.draft : null, published }] : [];
  });
});

export const pathCertifications = defineQuery('learning.pathCertifications', async (ctx) => {
  requireLearning(ctx, learningView);
  return [...(await policiesOn(ctx, dateOf(ctx))).values()].map(({ id, policy }) => ({ id, title: policy.title }));
});
