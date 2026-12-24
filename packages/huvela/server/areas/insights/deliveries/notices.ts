import { defineNotificationType, type NotificationLinkInput } from '../../../kernel/notifications';

function notice(key: 'delivery' | 'alert_firing' | 'definition_changed' | 'schedule_paused', link: (subject: NotificationLinkInput['subject']) => string) {
  const copy = `huvela.insights.deliveries.notifications.${key}`;
  return defineNotificationType({
    key: `insights.${key}`, labelKey: `${copy}.title`, titleKey: `${copy}.title`, bodyKey: `${copy}.body`,
    channels: ['in_app'], mandatory: false, sensitivity: 'normal', params: {},
    link: ({ subject }) => link(subject),
  });
}

export const deliveryNotice = notice('delivery', ({ kind, id }) => kind === 'analytics_result' ? `/huvela/insights/results/${id}` : '/huvela/insights');
export const alertNotice = notice('alert_firing', ({ id }) => `/huvela/insights/alerts/${id}`);
export const definitionNotice = notice('definition_changed', () => '/huvela/insights/views');
export const pausedNotice = notice('schedule_paused', () => '/huvela/insights/deliveries');
