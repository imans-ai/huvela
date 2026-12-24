/**
 * The subject kinds of the access module's records (ADR 0013), registered from its composition
 * file, and the "today" access is decided on.
 */
import type { Context } from '../http';
import { defineSubjectKind } from '../ids';
import { type LocalDate, TimeZone, today } from '../time';

export const accessProfileKind = defineSubjectKind('access_profile');
export const accessGrantKind = defineSubjectKind('access_grant');
export const personUserLinkKind = defineSubjectKind('person_user_link');
/** A Seen User, the subject of the demo persona switcher's events. */
export const accessSeenUserKind = defineSubjectKind('access_seen_user');

/**
 * The date authority is evaluated on ("authority as of today"). One date for the whole
 * Organization, in UTC, because access has no place of its own: a reporting line that starts
 * tomorrow in São Paulo confers nothing until the UTC day turns.
 */
export const accessToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
