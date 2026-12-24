/**
 * The notification of a Collective Absence: each member it was applied to is told, never asked to
 * accept. Mandatory, like the employer's vacation programming; the text names the dates only.
 */
import { defineNotificationType } from '../../../../kernel/notifications';

const KEY = 'huvela.time_off_collective.notifications.applied';

export const collectiveAppliedType = defineNotificationType({
  key: 'time-off.collective_absence_applied',
  labelKey: `${KEY}.label`,
  titleKey: `${KEY}.title`,
  bodyKey: `${KEY}.body`,
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  params: { startsOn: 'time', endsOn: 'time' },
  link: () => '/huvela/me/time-off',
});
