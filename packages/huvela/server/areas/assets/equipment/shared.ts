/**
 * Small helpers the group's commands share: the acting user for the `*_by` columns, trimmed text.
 */
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { NotificationSubject } from '../../../kernel/notifications';

/** The user acting, for the `*_by` columns; a machine principal acts as its user or under its label. */
export function actorId(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}

/** Trimmed text, or `null` when empty. */
export function text(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed === '' ? null : trimmed;
}

/** A record's audit subject as the subject of a Notification, whose access is checked again on read. */
export function noticeSubject(subject: { readonly kind: string; readonly id: Id; readonly personId?: Id; readonly employmentRelationshipId?: Id; readonly legalEntityId?: Id }): NotificationSubject {
  return {
    kind: subject.kind,
    id: subject.id,
    personId: subject.personId ?? null,
    relationshipId: subject.employmentRelationshipId ?? null,
    legalEntityId: subject.legalEntityId ?? null,
  };
}
