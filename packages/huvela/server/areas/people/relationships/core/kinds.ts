/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const relationshipKind = defineSubjectKind('employment_relationship');
export const movementKind = defineSubjectKind('movement');

/**
 * "Today" for the group's reads and worklists: the UTC date, as access decides authority. A
 * relationship's facts are dated; only the worklists and the record's default date read today.
 */
export const relationshipToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
