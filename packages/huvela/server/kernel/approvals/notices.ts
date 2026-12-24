/**
 * The Notifications of the approvals module, emitted inside the command that causes them:
 *
 * - `approvals.step_assigned` (mandatory, never muted): a step was assigned to you, when a stage
 *   activates, a re-resolution or a reassignment names you, or escalation adds you;
 * - `approvals.step_reminder`: a step of yours is still waiting;
 * - `approvals.case_outcome`: your request was decided, returned or expired.
 *
 * Each links to the decision panel of the case. The subject is the case alone (no Person anchor),
 * so whoever holds the Permission sees the notice; the trail itself checks access when it is read.
 */
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { type Recipient, defineNotificationType, emit } from '../notifications';
import { approvalCaseKind } from './kinds';

/** The decision panel of a case. */
export const casePage = (caseId: Id | string) => `/huvela/approvals/${caseId}`;

const copy = (name: string) => ({
  labelKey: `huvela.approvals.notifications.${name}.label`,
  titleKey: `huvela.approvals.notifications.${name}.title`,
  bodyKey: `huvela.approvals.notifications.${name}.body`,
  descriptionKey: `huvela.approvals.notifications.${name}.description`,
});

export const stepAssignedType = defineNotificationType({
  key: 'approvals.step_assigned',
  ...copy('step_assigned'),
  channels: ['in_app', 'email'],
  mandatory: true,
  sensitivity: 'normal',
  capability: 'huvela.approvals.decide',
  link: ({ subject }) => casePage(subject.id),
});

export const stepReminderType = defineNotificationType({
  key: 'approvals.step_reminder',
  ...copy('step_reminder'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  capability: 'huvela.approvals.decide',
  link: ({ subject }) => casePage(subject.id),
});

export const caseOutcomeType = defineNotificationType({
  key: 'approvals.case_outcome',
  ...copy('case_outcome'),
  channels: ['in_app'],
  mandatory: false,
  sensitivity: 'normal',
  link: ({ subject }) => casePage(subject.id),
});

/** Someone a notice goes to: a Person (followed through their link) or a Host User. */
export interface Addressee {
  readonly personId: Id | null;
  readonly userId: string | null;
}

const recipientsOf = (addressees: readonly Addressee[]): Recipient[] =>
  addressees.flatMap((item): Recipient[] => {
    if (item.personId) return [{ personId: item.personId }];
    return item.userId ? [{ userId: item.userId }] : [];
  });

/** Tells approvers a step waits for them; `key` keeps a repeated activation from notifying twice. */
export async function notifyAssigned(ctx: CommandContext, caseId: Id, addressees: readonly Addressee[], key: string): Promise<void> {
  const recipients = recipientsOf(addressees);
  if (recipients.length === 0) return;
  await emit(ctx, { type: stepAssignedType, recipients, subject: { kind: approvalCaseKind, id: caseId }, key });
}

export async function notifyReminder(ctx: CommandContext, caseId: Id, addressees: readonly Addressee[], key: string): Promise<void> {
  const recipients = recipientsOf(addressees);
  if (recipients.length === 0) return;
  await emit(ctx, { type: stepReminderType, recipients, subject: { kind: approvalCaseKind, id: caseId }, key });
}

export async function notifyOutcome(ctx: CommandContext, caseId: Id, requester: Addressee, key: string): Promise<void> {
  const recipients = recipientsOf([requester]);
  if (recipients.length === 0) return;
  await emit(ctx, { type: caseOutcomeType, recipients, subject: { kind: approvalCaseKind, id: caseId }, key });
}
