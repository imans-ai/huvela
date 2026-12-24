/**
 * The `notifications` kernel module's facts in the shared demo story, emitted through its own entry
 * point to the personas' Persons (their access links lead to the persona users):
 *
 * - three days ago the manager opened break-glass access: the administrator, who reviews it, has
 *   the unread mandatory notice, and the manager the reminder that it is short and reviewed;
 * - forty days ago the HR generalist did the same: both notices are read.
 *
 * The Contact Window's settings: the Manaus plant works in shifts and declares no single window;
 * the Curitiba warehouse opens on weekdays from 07:00 to 17:00 and on Saturday morning; São Paulo
 * and Lisbon keep their pack's default.
 *
 * Preferences: the Organization sends the DP calendar's daily summary in the app only (its type
 * reads as customised in the settings); the employee persona and the user who loads the demo stop
 * task assignments by e-mail (a customised type in their preferences, every other type at the
 * Organization's default, as for the manager persona). Mandatory types show their Required
 * channels. A type another module declares is skipped when that module is not registered.
 *
 * The personas' Grants of the access module's story reach their holders as Notifications through
 * the outbox, as any Grant does (`grant_given`, and `grant_ended` for the employee's ended one),
 * once the outbox delivers the story's events. Read by `server/demo/seeds.ts`; never in the
 * production bundle.
 */
import type { DemoSeed, DemoStory, PersonaCode } from '../../demo';
import { PERSONA_USER_PREFIX } from '../access';
import type { CommandContext } from '../http';
import { Duration } from '../quantities';
import { type DayOfWeek, Instant, LocalTime, TimeZone } from '../time';
import { breakGlassOpenedType, breakGlassReviewType } from './access-notices';
import { setEstablishmentContactWindow } from './contact-window';
import type { Channel } from './domain/channels';
import { emit } from './emit';
import { notificationType } from './ports';
import { markReadAt } from './read';
import { writePreference, writeSetting } from './settings';

const ACCESS_GRANT = 'access_grant';

function personaName(story: DemoStory, code: PersonaCode): string {
  const personId = story.persona(code).personId;
  const person = story.persons.find(item => item.id === personId);
  const name = person ? person.socialName ?? person.civilName : null;
  return name ? `${name.given} ${name.family}` : code;
}

/** A break-glass opened by `holder` some days before the anchor, at 09:00 UTC, told to the administrator. */
async function breakGlass(ctx: CommandContext, story: DemoStory, input: { key: string; holder: PersonaCode; daysAgo: number; read: boolean }): Promise<void> {
  const occurredAt = Instant.plus(Instant.startOfDay(story.date({ days: -input.daysAgo }), TimeZone.utc), Duration.of({ hours: 9 }));
  const endsAt = Instant.plus(occurredAt, Duration.hours(4));
  const subject = { kind: ACCESS_GRANT, id: story.id(`notifications:${input.key}`) };
  const key = `demo:${input.key}`;
  const review = await emit(ctx, {
    type: breakGlassReviewType,
    recipients: [{ personId: story.persona('administrator').personId }],
    subject,
    params: { holder: personaName(story, input.holder), endsAt: String(endsAt) },
    key,
    occurredAt,
  });
  const opened = await emit(ctx, {
    type: breakGlassOpenedType,
    recipients: [{ personId: story.persona(input.holder).personId }],
    subject,
    params: { endsAt: String(endsAt) },
    key,
    occurredAt,
  });
  if (input.read) await markReadAt(ctx, [...review.ids, ...opened.ids], Instant.plus(occurredAt, Duration.of({ hours: 2 })));
}

const span = (day: DayOfWeek, from: number, to: number) => ({ day, from: LocalTime.of(from, 0), to: LocalTime.of(to, 0) });

async function contactWindows(ctx: CommandContext, story: DemoStory): Promise<void> {
  await setEstablishmentContactWindow(ctx, { establishmentId: story.id('establishment:manaus'), setting: 'no_single_window' });
  const weekdays: DayOfWeek[] = [1, 2, 3, 4, 5];
  await setEstablishmentContactWindow(ctx, {
    establishmentId: story.id('establishment:curitiba'),
    setting: 'window',
    window: [...weekdays.map(day => span(day, 7, 17)), span(6, 7, 11)],
  });
}

const personaUser = (code: PersonaCode): string => `${PERSONA_USER_PREFIX}${code}`;

async function preferences(ctx: CommandContext): Promise<void> {
  const digest = notificationType('agenda.digest');
  if (digest) await writeSetting(ctx, digest, { enabled: true, channels: ['in_app'] });
  const assigned = notificationType('tasks.task_assigned');
  if (!assigned) return;
  const muted: Channel[] = ['email'];
  await writePreference(ctx, personaUser('employee'), assigned, muted);
  if (ctx.actor.kind === 'user') await writePreference(ctx, ctx.actor.userId, assigned, muted);
}

export const demo: DemoSeed = {
  dependsOn: ['access', 'structure'],
  async seed(ctx, story) {
    await contactWindows(ctx, story);
    await preferences(ctx);
    await breakGlass(ctx, story, { key: 'break-glass:hr-generalist', holder: 'hr_generalist', daysAgo: 40, read: true });
    await breakGlass(ctx, story, { key: 'break-glass:manager', holder: 'manager', daysAgo: 3, read: false });
  },
};
