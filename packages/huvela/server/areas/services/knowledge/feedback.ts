import { eq, sql } from 'drizzle-orm';
import { accessContext } from '../../../kernel/access';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { Instant } from '../../../kernel/time';
import { servicesToday } from '../offer/kinds';
import { invalid } from './content';
import { trackArticleFeedback } from './privacy';
import { readableVersion } from './reads';
import { servicesArticle as a, servicesArticleAnswered as answered, servicesArticleFeedback as feedback, servicesArticleReviewItem as item } from './schema';
import { articleWhere, audit, denied, lockArticle } from './store';

interface VersionRef { readonly key: string; readonly locale: string; readonly versionId: Id }

export const articleFeedback = defineCommand('services.articleFeedback', async (ctx, input: VersionRef & { helpful: boolean; comment?: string }) => {
  const comment = input.comment?.trim() || null;
  if (comment && comment.length > 1000) invalid('comment', 'comment');
  await lockArticle(ctx, input.key);
  const { row, version } = await readableVersion(ctx, input);
  const { personId } = await accessContext(ctx);
  if (personId === null) throw denied();
  const organizationId = ctx.organization.id;
  const submittedAt = ctx.clock.now();
  const [created] = await ctx.tx.insert(feedback).values({ organizationId, versionId: version.id, personId, helpful: input.helpful, comment, submittedAt })
    .onConflictDoNothing().returning({ id: feedback.id });
  if (!created) invalid('feedback_exists');
  await trackArticleFeedback(ctx, { id: created.id, personId, submittedAt });
  if (!input.helpful) {
    await ctx.tx.insert(item).values({ organizationId, articleId: row.id, referenceId: version.id, occurredAt: submittedAt }).onConflictDoNothing();
  }
  await audit(ctx, 'feedback_recorded', row.id, { versionId: version.id });
  return { recorded: true };
});

export const markAnswered = defineCommand('services.markAnswered', async (ctx, input: VersionRef) => {
  await lockArticle(ctx, input.key);
  const { row, version } = await readableVersion(ctx, input);
  await ctx.tx.insert(answered).values({ organizationId: ctx.organization.id, versionId: version.id, on: servicesToday(ctx), count: 1 })
    .onConflictDoUpdate({ target: [answered.organizationId, answered.versionId, answered.on], set: { count: sql`${answered.count} + 1` } });
  await audit(ctx, 'answered', row.id, { versionId: version.id });
  return { recorded: true };
});

/** One flag per citing Article and policy publication, even if delivery is retried. */
export async function onArticlePolicyPublished(ctx: CommandContext, input: { policyId: Id; versionId: Id; occurredAt: Instant }) {
  const organizationId = ctx.organization.id;
  const rows = await ctx.tx.select().from(a).where(articleWhere(ctx, eq(a.retired, false), sql`${a.policyIds} @> ${JSON.stringify([input.policyId])}::jsonb`));
  for (const row of rows) {
    const [created] = await ctx.tx.insert(item).values({
      organizationId, articleId: row.id, referenceId: input.versionId, policyId: input.policyId, occurredAt: input.occurredAt,
    }).onConflictDoNothing().returning({ id: item.id });
    if (created) await audit(ctx, 'policy_flagged', row.id, { policyId: input.policyId, versionId: input.versionId });
  }
}
