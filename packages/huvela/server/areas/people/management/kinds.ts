/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for authority: the UTC date, as the access module decides it (ADR 0016
 * item 6). A future-dated appointment confers nothing before its first day.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const appointmentKind = defineSubjectKind('management_appointment');

export const managementToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
