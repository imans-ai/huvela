/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const personKind = defineSubjectKind('person');
export const personIdentifierKind = defineSubjectKind('person_identifier');
export const peopleSettingKind = defineSubjectKind('people_setting');

/**
 * "Today" for a Person's reads: the UTC date, as access decides authority. A Person has no time
 * zone of their own until a relationship places them.
 */
export const personToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
