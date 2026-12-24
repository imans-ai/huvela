/**
 * The Notifications the access module's events cause (ADR 0008), declared and subscribed here
 * because cross-module reactions live in the reacting module.
 *
 * - **Break-glass**: the reviewers are told at once (mandatory: it cannot be muted), and the
 *   holder is reminded that the access is short and reviewed.
 * - **Grants**: the user given or losing access is told (optional). A break-glass Grant is left to
 *   the break-glass notices.
 *
 * Each handler is idempotent: the event's Grant is the duplicate key.
 */
import { breakGlassOpened, breakGlassReview, grantCreated, grantEnded } from '../access';
import type { CommandContext } from '../http';
import type { Id, SubjectRef } from '../ids';
import { subscribe } from '../outbox';
import { Duration } from '../quantities';
import { Instant } from '../time';
import { emit } from './emit';
import { defineNotificationType, registerNotificationType } from './ports';

const BREAK_GLASS_PAGE = '/huvela/settings/access/break-glass';
const MY_ACCESS_PAGE = '/huvela/me';

const copy = (name: string) => ({
  labelKey: `huvela.notifications.types.${name}.label`,
  titleKey: `huvela.notifications.types.${name}.title`,
  bodyKey: `huvela.notifications.types.${name}.body`,
  descriptionKey: `huvela.notifications.types.${name}.description`,
  categoryKey: 'huvela.notifications.categories.access',
});

/** To the reviewers: someone opened break-glass access. */
export const breakGlassReviewType = defineNotificationType({
  key: 'notifications.break_glass_review',
  ...copy('break_glass_review'),
  channels: ['in_app'],
  mandatory: true,
  sensitivity: 'normal',
  params: { holder: 'directory', endsAt: null },
  link: () => BREAK_GLASS_PAGE,
});

/** To the holder: their break-glass access is open, short and reviewed. */
export const breakGlassOpenedType = defineNotificationType({
  key: 'notifications.break_glass_opened',
  ...copy('break_glass_opened'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { endsAt: null },
  link: () => BREAK_GLASS_PAGE,
});

/** To a user given a Grant. */
export const grantGivenType = defineNotificationType({
  key: 'notifications.grant_given',
  ...copy('grant_given'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => MY_ACCESS_PAGE,
});

/** To a user whose Grant was ended early. */
export const grantEndedType = defineNotificationType({
  key: 'notifications.grant_ended',
  ...copy('grant_ended'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: () => MY_ACCESS_PAGE,
});

/**
 * When the access ends, as the instant itself: a notification is read long after it is emitted, so
 * the text names the moment (the client formats a parameter ending in `At` for the reader's locale
 * and zone) instead of a duration from an unstated one.
 */
function endOf(opened: Instant, endsAt: Instant | null): string {
  return String(endsAt ?? Instant.plus(opened, Duration.hours(1)));
}

async function onBreakGlass(ctx: CommandContext, event: { id: Id; occurredAt: Instant; subject: SubjectRef; data: { grantId: Id } }): Promise<void> {
  const review = await breakGlassReview(ctx, event.data.grantId);
  if (!review) return;
  const endsAt = endOf(event.occurredAt, review.endsAt);
  const subject = { kind: event.subject.kind, id: event.data.grantId };
  const key = `break-glass:${event.data.grantId}`;
  await emit(ctx, {
    type: breakGlassReviewType,
    recipients: review.reviewerUserIds.map(userId => ({ userId })),
    subject,
    params: { holder: review.holderName ?? review.holderUserId, endsAt },
    key,
    occurredAt: event.occurredAt,
  });
  await emit(ctx, { type: breakGlassOpenedType, recipients: [{ userId: review.holderUserId }], subject, params: { endsAt }, key, occurredAt: event.occurredAt });
}

/** Registers the types and subscribes to the access module's events; called from the composition file. */
export function registerAccessNotices(): void {
  for (const type of [breakGlassReviewType, breakGlassOpenedType, grantGivenType, grantEndedType]) registerNotificationType(type);
  subscribe(breakGlassOpened, { name: 'notifications.breakGlassReview', handle: onBreakGlass });
  subscribe(grantCreated, {
    name: 'notifications.grantGiven',
    async handle(ctx, event) {
      if (event.data.kind === 'break_glass') return;
      await emit(ctx, {
        type: grantGivenType,
        recipients: [{ userId: event.data.hostUserId }],
        subject: event.subject,
        key: `grant:${event.data.grantId}`,
        occurredAt: event.occurredAt,
      });
    },
  });
  subscribe(grantEnded, {
    name: 'notifications.grantEnded',
    async handle(ctx, event) {
      await emit(ctx, {
        type: grantEndedType,
        recipients: [{ userId: event.data.hostUserId }],
        subject: event.subject,
        key: `grant:${event.data.grantId}`,
        occurredAt: event.occurredAt,
      });
    },
  });
}
