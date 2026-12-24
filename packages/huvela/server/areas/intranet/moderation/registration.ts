/**
 * What moderation registers at boot, called from the group's composition file: the subject kinds,
 * the notification types, the item clock of cases, the capability rules of
 * `huvela.intranet.moderate` (a Grant only: no derived reach), and how a merge of two Persons moves
 * their reports and restrictions.
 */
import { and, eq } from 'drizzle-orm';
import { registerCapability } from '../../../kernel/access';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../../kernel/people-port';
import { registerItemClock } from '../../../kernel/privacy';
import { registerWorkHandler } from '../../../kernel/scheduler';
import { accessKind, accessRetention, endedNotice, noticeWork, notifyAccessEnded } from './access';
import { INTRANET_MODERATE } from '../publications/kinds';
import { moderationCaseKind, restrictionKind, wordListKind } from './kinds';
import { intranetContentReport, intranetModerationDecision, intranetPublishingRestriction } from './schema';
import { appealDecidedType, caseClock, contentRemovedType, moderationQueueType, reportDecidedType, restrictedType } from './signals';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const org = ctx.organization.id;
  await ctx.tx.update(intranetContentReport).set({ reporterPersonId: input.to })
    .where(and(eq(intranetContentReport.organizationId, org), eq(intranetContentReport.reporterPersonId, input.from)));
  await ctx.tx.update(intranetPublishingRestriction).set({ personId: input.to })
    .where(and(eq(intranetPublishingRestriction.organizationId, org), eq(intranetPublishingRestriction.personId, input.from)));
  await ctx.tx.update(intranetPublishingRestriction).set({ setByPersonId: input.to })
    .where(and(eq(intranetPublishingRestriction.organizationId, org), eq(intranetPublishingRestriction.setByPersonId, input.from)));
}

/** A decision is immutable evidence: it keeps the moderator who took it on the absorbed Person. */
const mergeRepoint: MergeRepoint = {
  module: 'intranet.moderation',
  moves: [intranetContentReport.reporterPersonId, intranetPublishingRestriction.personId, intranetPublishingRestriction.setByPersonId],
  keeps: [intranetModerationDecision.decidedByPersonId],
  repoint,
};

export function registerModeration(): void {
  for (const kind of [moderationCaseKind, restrictionKind, wordListKind]) subjectKinds.register(kind, 'intranet');
  registerNotificationType(moderationQueueType);
  registerNotificationType(reportDecidedType);
  registerNotificationType(contentRemovedType);
  registerNotificationType(appealDecidedType);
  registerNotificationType(restrictedType);
  registerItemClock(caseClock);
  subjectKinds.register(accessKind, 'intranet');
  registerItemClock(accessRetention);
  registerNotificationType(endedNotice);
  registerWorkHandler(noticeWork, (ctx, work) => notifyAccessEnded(ctx, work.payload.id));
  registerCapability(INTRANET_MODERATE, { owner: 'intranet', self: 'none', manager: 'none' });
  registerMergeRepoint(mergeRepoint);
}
