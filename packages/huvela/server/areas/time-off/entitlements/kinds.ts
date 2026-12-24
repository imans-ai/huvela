/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads: the date in the time zone of the relationship's Legal Entity
 * is what a balance is "as of", but reads that span entities use the UTC date, as access does.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const lotKind = defineSubjectKind('time_off_entitlement_lot');
export const policyKind = defineSubjectKind('time_off_policy');

/** "Today" for the group's reads and worklists. */
export const entitlementsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
