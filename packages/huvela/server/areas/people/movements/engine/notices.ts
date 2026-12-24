/**
 * The Notifications of the Movement engine, emitted inside the command or the decision that causes
 * them. Parameters are codes and dates, never a value of a fact group.
 *
 * - `people.movement_applied`: to the person, every applied Movement about them (a Correction
 *   too); it opens their own record.
 * - `people.movement_stale`: to the requester, a Movement that could not be applied because what it
 *   was based on changed; it opens "My requests", where it is proposed again.
 *
 * The outcome of the Approval Case reaches the requester through the approvals module's own notice.
 */
import type { CommandContext } from '../../../../kernel/http';
import type { Id } from '../../../../kernel/ids';
import { defineNotificationType, emit } from '../../../../kernel/notifications';
import type { LocalDate } from '../../../../kernel/time';
import type { MovementSubject } from '../../relationships/core/movements';
import { movementKind } from '../../relationships/core/kinds';

const copy = (name: string) => ({
  labelKey: `huvela.people.movements_engine.notifications.${name}.label`,
  titleKey: `huvela.people.movements_engine.notifications.${name}.title`,
  bodyKey: `huvela.people.movements_engine.notifications.${name}.body`,
  descriptionKey: `huvela.people.movements_engine.notifications.${name}.description`,
});

export const movementAppliedNotice = defineNotificationType<'type' | 'effectiveOn' | 'correction'>({
  key: 'people.movement_applied',
  ...copy('movement_applied'),
  channels: ['in_app', 'email'],
  mandatory: false,
  sensitivity: 'normal',
  params: { type: null, effectiveOn: null, correction: null },
  link: () => '/huvela/me/record',
});

export const movementStaleNotice = defineNotificationType<'type' | 'effectiveOn'>({
  key: 'people.movement_stale',
  ...copy('movement_stale'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  params: { type: null, effectiveOn: null },
  link: () => '/huvela/team/requests',
});

/** Tells the person a Movement about them was applied; one notice per Movement. */
export async function notifyApplied(ctx: CommandContext, input: { movementId: Id; subject: MovementSubject; type: string; effectiveDate: LocalDate; correction: boolean }): Promise<void> {
  await emit(ctx, {
    type: movementAppliedNotice,
    recipients: [{ personId: input.subject.personId }],
    subject: { kind: movementKind, id: input.movementId, personId: input.subject.personId, relationshipId: input.subject.id, legalEntityId: input.subject.legalEntityId },
    params: { type: input.type, effectiveOn: input.effectiveDate, correction: input.correction ? 'yes' : 'no' },
    key: `applied:${input.movementId}`,
  });
}

/** Tells the requester a Movement went back to them as stale. */
export async function notifyStale(ctx: CommandContext, input: { movementId: Id; requestedBy: string; subject: MovementSubject; type: string; effectiveDate: LocalDate; version: number }): Promise<void> {
  if (input.requestedBy.startsWith('machine:')) return;
  await emit(ctx, {
    type: movementStaleNotice,
    recipients: [{ userId: input.requestedBy }],
    subject: { kind: movementKind, id: input.movementId, personId: input.subject.personId, relationshipId: input.subject.id, legalEntityId: input.subject.legalEntityId },
    params: { type: input.type, effectiveOn: input.effectiveDate },
    key: `stale:${input.movementId}:${input.version}`,
  });
}
