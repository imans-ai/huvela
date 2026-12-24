import { defineNotificationType } from '../../kernel/notifications';

const copy = 'huvela.issuance.reminders';
export const storeroom = 'issuance.storeroom_clerk';

export const workerReminder = defineNotificationType({
  key: 'issuance.worker_reminder', labelKey: `${copy}.worker`, titleKey: `${copy}.worker`, bodyKey: `${copy}.worker_body`,
  channels: ['in_app'], mandatory: false, sensitivity: 'normal', link: () => '/huvela/me/received',
});

export const counterReminder = defineNotificationType({
  key: 'issuance.counter_reminder', labelKey: `${copy}.counter`, titleKey: `${copy}.counter`, bodyKey: `${copy}.counter_body`,
  channels: ['in_app'], mandatory: false, sensitivity: 'normal', link: () => '/huvela/issuance/pending',
});
