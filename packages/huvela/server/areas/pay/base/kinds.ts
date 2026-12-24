/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads. Base pay rows are about an Employment Relationship, whose
 * kind is the `people` area's.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const payScheduleKind = defineSubjectKind('pay_schedule');

/** A base pay row, the subject of the access log when a screen reads base pay. */
export const payBaseKind = defineSubjectKind('pay_base');

/** "Today" for the group's reads: the UTC date, as access decides authority. */
export const payToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
