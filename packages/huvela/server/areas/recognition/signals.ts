/**
 * What the `recognition` area tells other modules and people.
 *
 * - Events, ids only: `recognition.recognition.published.v1` when a Recognition becomes public
 *   (every recipient allowed it), `recognition.recognition.withdrawn.v1` when one that was public
 *   leaves every screen (withdrawn, hidden by a recipient or by a moderator). The intranet reads
 *   the current rendition through `forFeed`; nothing is copied.
 * - Notifications: `recognition.received` (optional) to each recipient who has a Host User;
 *   `recognition.hidden` (mandatory) to the author when a moderator hides their Recognition. The
 *   publication question of `ask_me_first` is an Inbox item, not a notification.
 * - The item clock `recognition.removed_text`: the message of a Recognition that left every
 *   screen is disposed of 90 days after it left; the moderation fact stays.
 */
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { Id } from '../../kernel/ids';
import { defineNotificationType } from '../../kernel/notifications';
import { defineEventType } from '../../kernel/outbox';
import { defineItemClock } from '../../kernel/privacy';
import { REMOVED_TEXT_DAYS } from './domain/model';
import { MINE_PAGE, recognitionKind } from './kinds';
import { recognitionRecognition } from './schema';

export const recognitionPublished = defineEventType('recognition.recognition.published.v1', z.object({ recognitionId: Id.schema }));

export const recognitionWithdrawn = defineEventType('recognition.recognition.withdrawn.v1', z.object({ recognitionId: Id.schema }));

export const receivedType = defineNotificationType({
  key: 'recognition.received',
  labelKey: 'huvela.recognition.notifications.received.label',
  titleKey: 'huvela.recognition.notifications.received.title',
  bodyKey: 'huvela.recognition.notifications.received.body',
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => MINE_PAGE,
});

export const hiddenType = defineNotificationType({
  key: 'recognition.hidden',
  labelKey: 'huvela.recognition.notifications.hidden.label',
  titleKey: 'huvela.recognition.notifications.hidden.title',
  bodyKey: 'huvela.recognition.notifications.hidden.body',
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  link: () => MINE_PAGE,
});

/** The activity whose data the removed messages are, declared in `privacy.ts`. */
export const RECOGNITIONS_ACTIVITY = 'recognition.recognitions';

export const removedTextClock = defineItemClock({
  key: 'recognition.removed_text',
  activity: RECOGNITIONS_ACTIVITY,
  itemKind: recognitionKind,
  triggers: [{ field: 'removedOn', afterDays: REMOVED_TEXT_DAYS }],
  dispose: async (ctx, item) => {
    await ctx.tx.update(recognitionRecognition).set({ message: null })
      .where(and(eq(recognitionRecognition.organizationId, ctx.organization.id), eq(recognitionRecognition.id, item.item.id)));
  },
});
