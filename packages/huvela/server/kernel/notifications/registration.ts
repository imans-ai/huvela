/**
 * What the notifications module registers at boot, called from its composition file: the subject
 * kinds of its records, the delivery of external channels through the outbox, the Notifications
 * the access module's events cause, the Host activity source, and how its Person ids move when two
 * Persons are merged.
 */
import { subjectKinds } from '../ids';
import { subscribe } from '../outbox';
import { registerMergeRepoint } from '../people-port';
import { registerAccessNotices } from './access-notices';
import { registerActivitySource } from './activity';
import { deliverySubscriber } from './delivery';
import { notificationEmitted } from './events';
import { contactPolicyKind, establishmentWindowKind, notificationKind, notificationPreferenceKind, notificationSettingKind } from './kinds';
import { notificationsMergeRepoint } from './merge';

export function registerNotifications(): void {
  subjectKinds.register(notificationKind, 'notifications');
  subjectKinds.register(notificationSettingKind, 'notifications');
  subjectKinds.register(notificationPreferenceKind, 'notifications');
  subjectKinds.register(contactPolicyKind, 'notifications');
  subjectKinds.register(establishmentWindowKind, 'notifications');
  subscribe(notificationEmitted, deliverySubscriber);
  registerAccessNotices();
  registerActivitySource();
  registerMergeRepoint(notificationsMergeRepoint);
}
