/**
 * What a publication tells: each worker whose Planned Shifts it added, changed or removed gets the
 * mandatory in-app notification "my roster published or changed", with the first and last date it
 * touched; the outbox event `worktime.roster.published.v1` carries references only.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineEventType } from '../../../kernel/outbox';
import { LocalDate } from '../../../kernel/time';
import { MY_ROSTER_PAGE } from './kinds';

export const rosterPublishedType = defineNotificationType({
  key: 'worktime.roster_published',
  labelKey: 'huvela.worktime.rosters.notifications.roster_published.label',
  descriptionKey: 'huvela.worktime.rosters.notifications.roster_published.description',
  titleKey: 'huvela.worktime.rosters.notifications.roster_published.title',
  bodyKey: 'huvela.worktime.rosters.notifications.roster_published.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { fromOn: null, toOn: null, lateDays: null },
  link: () => MY_ROSTER_PAGE,
});

export const rosterPublished = defineEventType('worktime.roster.published.v1', z.object({
  rosterId: Id.schema,
  versionId: Id.schema,
  establishmentId: Id.schema,
  from: LocalDate.schema,
  to: LocalDate.schema,
  relationshipIds: z.array(Id.schema),
}));
