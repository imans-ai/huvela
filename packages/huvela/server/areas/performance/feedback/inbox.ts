/**
 * The Inbox sources of the `feedback` group:
 *
 * - `performance.feedback_invitations`: one item per Feedback Request the viewer is invited to and
 *   has not answered or declined yet, due on its date, acted on in For me › Growth.
 * - `performance.feedback_moderation`: for moderators, one item per reported Feedback their Grants
 *   reach, without its content (opening it is the moderation page's logged read).
 */
import type { InboxSource } from '../../../kernel/inbox';
import { PERFORMANCE_PARTICIPATE } from '../templates/common';
import { MODERATION_PAGE, MY_GROWTH_PAGE, PERFORMANCE_MODERATE } from './common';
import { pendingModeration } from './moderation';
import { myRequests } from './requests';

async function pendingInvitations(ctx: Parameters<InboxSource['count']>[0]) {
  return (await myRequests(ctx, {})).invited.filter(item => item.state === 'pending');
}

export const invitationsSource: InboxSource = {
  key: 'performance.feedback_invitations',
  kind: 'work',
  permission: PERFORMANCE_PARTICIPATE,
  async pending(ctx) {
    return (await pendingInvitations(ctx)).map(item => ({
      id: item.id,
      titleKey: 'huvela.performance.feedback.inbox.invitation',
      params: { subject: item.subject.name ?? '—' },
      party: item.asker.name ? { role: 'requester' as const, name: item.asker.name } : null,
      since: item.createdAt,
      dueOn: item.dueOn,
      link: `${MY_GROWTH_PAGE}?invitation=${item.id}`,
      version: item.version,
    }));
  },
  async count(ctx) {
    return { total: (await pendingInvitations(ctx)).length, overdue: 0 };
  },
};

export const moderationSource: InboxSource = {
  key: 'performance.feedback_moderation',
  kind: 'work',
  permission: PERFORMANCE_MODERATE,
  async pending(ctx) {
    return (await pendingModeration(ctx)).map(item => ({
      id: item.itemId,
      titleKey: 'huvela.performance.feedback.inbox.reported',
      since: item.since,
      link: `${MODERATION_PAGE}?item=${item.itemId}`,
    }));
  },
  async count(ctx) {
    return { total: (await pendingModeration(ctx)).length, overdue: 0 };
  },
};
