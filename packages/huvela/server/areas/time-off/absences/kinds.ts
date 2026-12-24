/**
 * The subject kind of an Absence (ADR 0013), registered from the group's composition file, and the
 * "today" the group decides what is past on.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, type TimeZone, today } from '../../../kernel/time';

export const absenceKind = defineSubjectKind('time_off_absence');

/** "Today" in the Legal Entity's zone: what is past for a retroactive write. */
export const todayIn = (ctx: Context, zone: TimeZone): LocalDate => today(ctx.clock, zone);
