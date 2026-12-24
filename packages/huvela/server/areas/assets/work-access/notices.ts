/**
 * Who the Custodians of a Work Resource are and the group's notifications. The Custodian is the
 * resource's named Person, else the holders of the `access_custodian` profile whose Grant covers
 * the relationship, else the HR generalists who do.
 */
import { profileHolders } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { type Recipient, defineNotificationType } from '../../../kernel/notifications';
import { MY_EQUIPMENT_PAGE, WORK_ACCESS_PAGE, WORK_ACCESS_VIEW } from './kinds';

export const ACCESS_CUSTODIAN_PROFILE = 'assets.access_custodian';
const FALLBACK = 'hr_generalist';
const ACCESS_REVIEWS_PAGE = '/huvela/assets/access-reviews';

export async function accessCustodiansOf(ctx: OperationContext, input: { legalEntityId: Id; relationshipId: Id; namedPersonId: Id | null }): Promise<Recipient[]> {
  if (input.namedPersonId) return [{ personId: input.namedPersonId }];
  const subjects = [{ legalEntityId: input.legalEntityId, relationshipId: input.relationshipId }];
  let holders = await profileHolders(ctx, { profile: ACCESS_CUSTODIAN_PROFILE, subjects });
  if (holders.length === 0) holders = await profileHolders(ctx, { profile: FALLBACK, subjects });
  return holders.map(holder => ({ userId: holder.userId }));
}

/** A line entered the access Custodian's queue: to grant, to remove, a failed removal, an escalated review. */
export const accessQueueType = defineNotificationType({
  key: 'assets.access_queue_item',
  labelKey: 'huvela.assets.work_access.notifications.queue_item.label',
  titleKey: 'huvela.assets.work_access.notifications.queue_item.title',
  bodyKey: 'huvela.assets.work_access.notifications.queue_item.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { section: null },
  capability: WORK_ACCESS_VIEW,
  link: () => WORK_ACCESS_PAGE,
});

/** An Access Review is waiting on the reviewer (the line manager, else the resource owner). */
export const reviewDueType = defineNotificationType({
  key: 'assets.access_review_due',
  labelKey: 'huvela.assets.work_access.notifications.review_due.label',
  titleKey: 'huvela.assets.work_access.notifications.review_due.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { dueOn: null },
  link: () => ACCESS_REVIEWS_PAGE,
});

/** A request for a resource waits on its owner's approval. */
export const ownerApprovalType = defineNotificationType({
  key: 'assets.access_owner_approval',
  labelKey: 'huvela.assets.work_access.notifications.owner_approval.label',
  titleKey: 'huvela.assets.work_access.notifications.owner_approval.title',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: () => ACCESS_REVIEWS_PAGE,
});

/** The holder is told their access is active (no identifier in the notice). */
export const accessActiveType = defineNotificationType({
  key: 'assets.access_active',
  labelKey: 'huvela.assets.work_access.notifications.active.label',
  titleKey: 'huvela.assets.work_access.notifications.active.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => MY_EQUIPMENT_PAGE,
});

export const WORK_ACCESS_NOTIFICATION_TYPES = [accessQueueType, reviewDueType, ownerApprovalType, accessActiveType] as const;
