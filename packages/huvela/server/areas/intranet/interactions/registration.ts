/**
 * What posts, comments, reactions and the Community Guidelines register at boot, called from the
 * group's composition file: the subject kinds, the notification types, the item clocks of posts
 * and comments, and how a merge of two Persons moves what they wrote, reacted and confirmed.
 */
import { and, eq } from 'drizzle-orm';
import type { CommandContext } from '../../../kernel/http';
import { type Id, subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { type MergeRepoint, registerMergeRepoint } from '../../../kernel/people-port';
import { registerItemClock } from '../../../kernel/privacy';
import { commentKind, guidelinesKind } from './kinds';
import { intranetComment, intranetGuidelinesConfirmation, intranetMention, intranetReaction } from './schema';
import { commentClock, commentsOnMyPostType, mentionType, postClock, replyType } from './signals';

async function repoint(ctx: CommandContext, input: { readonly from: Id; readonly to: Id }): Promise<void> {
  const org = ctx.organization.id;
  await ctx.tx.update(intranetComment).set({ authorPersonId: input.to }).where(and(eq(intranetComment.organizationId, org), eq(intranetComment.authorPersonId, input.from)));
  await ctx.tx.update(intranetMention).set({ personId: input.to }).where(and(eq(intranetMention.organizationId, org), eq(intranetMention.personId, input.from)));
  await ctx.tx.update(intranetReaction).set({ personId: input.to }).where(and(eq(intranetReaction.organizationId, org), eq(intranetReaction.personId, input.from)));
  await ctx.tx.update(intranetGuidelinesConfirmation).set({ personId: input.to })
    .where(and(eq(intranetGuidelinesConfirmation.organizationId, org), eq(intranetGuidelinesConfirmation.personId, input.from)));
}

const mergeRepoint: MergeRepoint = {
  module: 'intranet.interactions',
  moves: [intranetComment.authorPersonId, intranetMention.personId, intranetReaction.personId, intranetGuidelinesConfirmation.personId],
  repoint,
};

export function registerInteractions(): void {
  subjectKinds.register(commentKind, 'intranet');
  subjectKinds.register(guidelinesKind, 'intranet');
  registerNotificationType(mentionType);
  registerNotificationType(replyType);
  registerNotificationType(commentsOnMyPostType);
  registerItemClock(postClock);
  registerItemClock(commentClock);
  registerMergeRepoint(mergeRepoint);
}
