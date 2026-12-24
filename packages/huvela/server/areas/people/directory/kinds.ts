/**
 * The subject kind of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for the Directory.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const visibilityRestrictionKind = defineSubjectKind('visibility_restriction');

/** "Today" for the Directory: the UTC date, as access decides authority. */
export const directoryToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
