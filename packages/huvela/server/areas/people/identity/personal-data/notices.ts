/**
 * What the person is told: every applied change to their personal data, whoever made it
 * (transparency, and the way a person notices someone changing their data behind their back), and
 * the decision on a request they made. Both are mandatory and link to their own record; neither
 * carries a value.
 */
import { defineNotificationType } from '../../../../kernel/notifications';
import { MY_RECORD_PAGE } from './kinds';

export const personalDataChangedType = defineNotificationType({
  key: 'people.personal_data_changed',
  labelKey: 'huvela.people.identity_personal_data.notifications.changed.label',
  descriptionKey: 'huvela.people.identity_personal_data.notifications.changed.description',
  titleKey: 'huvela.people.identity_personal_data.notifications.changed.title',
  bodyKey: 'huvela.people.identity_personal_data.notifications.changed.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: () => MY_RECORD_PAGE,
});

export const changeRequestDecidedType = defineNotificationType({
  key: 'people.change_request_decided',
  labelKey: 'huvela.people.identity_personal_data.notifications.decided.label',
  descriptionKey: 'huvela.people.identity_personal_data.notifications.decided.description',
  titleKey: 'huvela.people.identity_personal_data.notifications.decided.title',
  bodyKey: 'huvela.people.identity_personal_data.notifications.decided.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: () => MY_RECORD_PAGE,
});
