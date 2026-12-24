/**
 * What moderation tells people, and the item clock that ends each case on its own day.
 *
 * - `intranet.moderation_queue` to moderators: an item was hidden pending review (by the threshold,
 *   by a reason that hides at once, by the word list) or an author appealed.
 * - `intranet.report_decided` to each reporter, when a case is decided; it never names the author's
 *   appeal or anyone else.
 * - `intranet.content_removed` to the author, with the reason; it never names a reporter.
 * - `intranet.appeal_decided` to the author.
 * - `intranet.publishing_restricted` to the restricted person, with the end.
 *
 * None is external; the ones about the person's own content or posting cannot be muted.
 * The clock `intranet.case_retention` keeps a case, its reports and decisions 12 months after a
 * dismissal, 2 years after an upheld removal, 5 years when it was appealed, led to a restriction or
 * was handed to the ethics channel; the removed content goes with it.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineItemClock } from '../../../kernel/privacy';
import { disposeAttachment } from '../publications/attachments';
import { INTRANET_MODERATE, publicationPage } from '../publications/kinds';
import { disposeComment, disposePost } from '../interactions/signals';
import { CASE_RETENTION_DAYS } from './domain/model';
import { MODERATION_ACTIVITY, MODERATION_PAGE, casePage, moderationCaseKind } from './kinds';
import { intranetContentReport, intranetEthicsHandover, intranetModerationCase, intranetModerationDecision } from './schema';

export const moderationQueueType = defineNotificationType({
  key: 'intranet.moderation_queue',
  labelKey: 'huvela.intranet.moderation.notifications.queue.label',
  titleKey: 'huvela.intranet.moderation.notifications.queue.title',
  bodyKey: 'huvela.intranet.moderation.notifications.queue.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { why: null },
  capability: INTRANET_MODERATE,
  link: ({ subject }) => casePage(subject.id),
});

export const reportDecidedType = defineNotificationType({
  key: 'intranet.report_decided',
  labelKey: 'huvela.intranet.moderation.notifications.report_decided.label',
  titleKey: 'huvela.intranet.moderation.notifications.report_decided.title',
  bodyKey: 'huvela.intranet.moderation.notifications.report_decided.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { outcome: null },
  link: () => null,
});

export const contentRemovedType = defineNotificationType({
  key: 'intranet.content_removed',
  labelKey: 'huvela.intranet.moderation.notifications.content_removed.label',
  titleKey: 'huvela.intranet.moderation.notifications.content_removed.title',
  bodyKey: 'huvela.intranet.moderation.notifications.content_removed.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { reason: 'intranet_activity', publicationId: null },
  link: ({ params }) => (typeof params.publicationId === 'string' ? publicationPage(params.publicationId) : MODERATION_PAGE),
});

export const appealDecidedType = defineNotificationType({
  key: 'intranet.appeal_decided',
  labelKey: 'huvela.intranet.moderation.notifications.appeal_decided.label',
  titleKey: 'huvela.intranet.moderation.notifications.appeal_decided.title',
  bodyKey: 'huvela.intranet.moderation.notifications.appeal_decided.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { outcome: null },
  link: () => null,
});

export const restrictedType = defineNotificationType({
  key: 'intranet.publishing_restricted',
  labelKey: 'huvela.intranet.moderation.notifications.restricted.label',
  titleKey: 'huvela.intranet.moderation.notifications.restricted.title',
  bodyKey: 'huvela.intranet.moderation.notifications.restricted.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { endsAt: null },
  link: () => null,
});

/** Removes a case with its reports, decisions and hand-over, and the content it removed; called by the disposal path. */
export async function disposeCase(ctx: CommandContext, caseId: Id): Promise<void> {
  const org = ctx.organization.id;
  const [row] = await ctx.tx.select().from(intranetModerationCase).where(and(eq(intranetModerationCase.organizationId, org), eq(intranetModerationCase.id, caseId)));
  if (!row) return;
  await ctx.tx.delete(intranetContentReport).where(and(eq(intranetContentReport.organizationId, org), eq(intranetContentReport.caseId, caseId)));
  await ctx.tx.delete(intranetModerationDecision).where(and(eq(intranetModerationDecision.organizationId, org), eq(intranetModerationDecision.caseId, caseId)));
  await ctx.tx.delete(intranetEthicsHandover).where(and(eq(intranetEthicsHandover.organizationId, org), eq(intranetEthicsHandover.caseId, caseId)));
  await ctx.tx.delete(intranetModerationCase).where(eq(intranetModerationCase.id, caseId));
  if (row.outcome === 'remove' || row.outcome === 'uphold') {
    if (row.targetKind === 'attachment') await disposeAttachment(ctx, row.targetId);
    else if (row.targetKind === 'comment') await disposeComment(ctx, row.targetId);
    else await disposePost(ctx, row.targetId);
  }
}

export const caseClock = defineItemClock({
  key: 'intranet.case_retention',
  activity: MODERATION_ACTIVITY,
  itemKind: moderationCaseKind,
  triggers: [
    { field: 'dismissed', afterDays: CASE_RETENTION_DAYS.dismissed },
    { field: 'upheld', afterDays: CASE_RETENTION_DAYS.upheld },
    { field: 'escalated', afterDays: CASE_RETENTION_DAYS.escalated },
  ],
  dispose: async (ctx, item) => disposeCase(ctx, item.item.id),
});
