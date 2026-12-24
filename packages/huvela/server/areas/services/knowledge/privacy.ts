import { and, eq, gte } from 'drizzle-orm';
import { recordAuditEvent } from '../../../kernel/audit';
import type { ProcessingDeclaration } from '../../../db/schema/columns';
import type { CommandContext, OperationContext } from '../../../kernel/http';
import { type Id, defineSubjectKind } from '../../../kernel/ids';
import { defineItemClock, trackItem } from '../../../kernel/privacy';
import { Instant, LocalDate, TimeZone } from '../../../kernel/time';
import { KNOWLEDGE_KEY } from './content';
import { servicesArticle, servicesArticleEdition, servicesArticleFeedback, servicesArticleVersion } from './schema';

export const articleFeedbackKind = defineSubjectKind('service_article_feedback');
export const articleFeedbackRetention = defineItemClock({
  key: 'services.article_feedback_retention', activity: 'services.article_feedback', itemKind: articleFeedbackKind,
  triggers: [{ field: 'disposableOn', afterDays: 0 }],
  async dispose(ctx, { item }) {
    const table = servicesArticleFeedback;
    const rows = await ctx.tx.delete(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, item.id))).returning({ id: table.id });
    if (rows.length) await recordAuditEvent(ctx, { action: 'services.article_feedback.disposed', subject: item,
      changes: [{ table, id: item.id, fields: [table.id] }] });
  },
});

export async function trackArticleFeedback(ctx: CommandContext, input: { id: Id; personId: Id; submittedAt: Instant }) {
  await trackItem(ctx, { clock: articleFeedbackRetention, item: { kind: articleFeedbackKind, id: input.id }, personIds: [input.personId],
    fields: { disposableOn: LocalDate.addYears(Instant.inZone(input.submittedAt, TimeZone.utc).date, 2) } });
  const table = servicesArticleFeedback;
  await ctx.tx.update(table).set({ retentionTracked: true }).where(and(eq(table.organizationId, ctx.organization.id), eq(table.id, input.id)));
  await recordAuditEvent(ctx, { action: 'services.article_feedback.retention_tracked', subject: { kind: articleFeedbackKind, id: input.id },
    changes: [{ table, id: input.id, fields: [table.retentionTracked] }] });
}

export const privacy = [
  {
    activity: 'services.official_guidance',
    purposeKey: `${KNOWLEDGE_KEY}.privacy.guidance`,
    dataClasses: ['employment'],
    tables: [servicesArticle, servicesArticleEdition, servicesArticleVersion],
    legalBasis: 'legitimate_interest',
    retention: 'labour.records',
  },
  {
    activity: 'services.article_feedback',
    purposeKey: `${KNOWLEDGE_KEY}.privacy.feedback`,
    dataClasses: ['employment'],
    tables: [servicesArticleFeedback],
    legalBasis: 'legitimate_interest',
    retention: 'services.article_feedback',
    export: async (ctx, personId) => {
      const table = servicesArticleFeedback;
      const cutoff = new Date(ctx.clock.now());
      cutoff.setUTCFullYear(cutoff.getUTCFullYear() - 2);
      return ctx.tx.select().from(table).where(and(eq(table.organizationId, ctx.organization.id), eq(table.personId, personId), gte(table.submittedAt, Instant.parse(cutoff.toISOString()))));
    },
  },
] as const satisfies readonly ProcessingDeclaration<OperationContext>[];
