/**
 * What the Publications group tells other modules and people.
 *
 * - Events (references only, no per-person event leaves the area): `intranet.publication.published.v1`
 *   when a version reaches readers (the first one and every later one), and
 *   `intranet.publication.withdrawn.v1`.
 * - Notifications: `intranet.announcement_important` (mandatory) to the addressed readers when an
 *   important announcement publishes, once per version. Recipients are decided by the visibility
 *   rule at emit; the `announcements` group sends `intranet.confirmation_requested`.
 * - Due work: `intranet.publishScheduled` at a scheduled instant. Expiry, unpinning and the end of
 *   the Home banner are evaluated at read time.
 */
import { z } from 'zod';
import { Id } from '../../../kernel/ids';
import { defineNotificationType } from '../../../kernel/notifications';
import { defineEventType } from '../../../kernel/outbox';
import { defineWorkKind } from '../../../kernel/scheduler';
import { PUBLICATION_KINDS } from './domain/model';
import { publicationPage } from './kinds';

export const publicationPublished = defineEventType('intranet.publication.published.v1', z.object({
  publicationId: Id.schema,
  kind: z.enum(PUBLICATION_KINDS),
  spaceId: Id.schema,
  versionId: Id.schema,
  number: z.number().int(),
  first: z.boolean(),
}));

export const publicationWithdrawn = defineEventType('intranet.publication.withdrawn.v1', z.object({
  publicationId: Id.schema,
  kind: z.enum(PUBLICATION_KINDS),
  spaceId: Id.schema,
}));

export const importantAnnouncementType = defineNotificationType({
  key: 'intranet.announcement_important',
  labelKey: 'huvela.intranet.publications.notifications.important.label',
  titleKey: 'huvela.intranet.publications.notifications.important.title',
  bodyKey: 'huvela.intranet.publications.notifications.important.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { title: 'internal_content', issuer: null },
  link: ({ subject }) => publicationPage(subject.id),
});

export const publishScheduledWork = defineWorkKind('intranet.publishScheduled', z.object({ publicationId: Id.schema }));
