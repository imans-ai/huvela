/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the actor helpers its commands share.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';

export const programmingKind = defineSubjectKind('time_off_vacation_programming');
export const electionKind = defineSubjectKind('time_off_thirteenth_advance_election');
export const openingKind = defineSubjectKind('time_off_vacation_opening');

/** The Host User acting, as stored in `requested_by`, `confirmed_by` and `decided_by`. */
export function actorId(ctx: Context): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? ctx.actor.principalId;
}
