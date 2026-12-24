/**
 * Who the Custodians of an item are and the group's notifications ("Events, notifications and due
 * work"). The Custodian of an Asset Type is its named Person, else the holders of the
 * `assets.asset_custodian` Access Profile whose Grant covers the holder, else the HR generalists
 * who do, so a small company configures nothing. Custodians are told about their queue; the holder
 * about a term to accept and a return due; the manager only that a return is pending, never what.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { profileHolders } from '../../../kernel/access';
import { type Recipient, defineNotificationType } from '../../../kernel/notifications';
import { ASSETS_VIEW, MY_EQUIPMENT_PAGE, QUEUE_PAGE } from './kinds';

/** The reference Access Profile of equipment Custodians, shipped by this group's defaults. */
export const ASSET_CUSTODIAN_PROFILE = 'assets.asset_custodian';
/** The fallback Custodians when nobody holds the Custodian profile in scope. */
export const FALLBACK_CUSTODIAN_PROFILE = 'hr_generalist';

/** The Custodians of something held under a Legal Entity (and a relationship), as notification recipients. */
export async function custodiansOf(ctx: OperationContext, input: { legalEntityId: Id; relationshipId?: Id | null; namedPersonId?: Id | null }): Promise<Recipient[]> {
  if (input.namedPersonId) return [{ personId: input.namedPersonId }];
  const subjects = [{ legalEntityId: input.legalEntityId, relationshipId: input.relationshipId ?? null }];
  let holders = await profileHolders(ctx, { profile: ASSET_CUSTODIAN_PROFILE, subjects });
  if (holders.length === 0) holders = await profileHolders(ctx, { profile: FALLBACK_CUSTODIAN_PROFILE, subjects });
  return holders.map(holder => ({ userId: holder.userId }));
}

/** A line entered a Custodian's queue: something to provide, a return due, a request, an occurrence. */
export const queueItemType = defineNotificationType({
  key: 'assets.queue_item',
  labelKey: 'huvela.assets.equipment.notifications.queue_item.label',
  descriptionKey: 'huvela.assets.equipment.notifications.queue_item.description',
  titleKey: 'huvela.assets.equipment.notifications.queue_item.title',
  bodyKey: 'huvela.assets.equipment.notifications.queue_item.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { section: null },
  capability: ASSETS_VIEW,
  link: () => QUEUE_PAGE,
});

/** A return is due from the holder, with the date. */
export const returnDueType = defineNotificationType({
  key: 'assets.return_due',
  labelKey: 'huvela.assets.equipment.notifications.return_due.label',
  descriptionKey: 'huvela.assets.equipment.notifications.return_due.description',
  titleKey: 'huvela.assets.equipment.notifications.return_due.title',
  bodyKey: 'huvela.assets.equipment.notifications.return_due.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { dueOn: null },
  link: () => MY_EQUIPMENT_PAGE,
});

/** The manager is told only that a report has a return pending. */
export const returnPendingType = defineNotificationType({
  key: 'assets.return_pending',
  labelKey: 'huvela.assets.equipment.notifications.return_pending.label',
  descriptionKey: 'huvela.assets.equipment.notifications.return_pending.description',
  titleKey: 'huvela.assets.equipment.notifications.return_pending.title',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => null,
});

export const NOTIFICATION_TYPES = [queueItemType, returnDueType, returnPendingType] as const;
