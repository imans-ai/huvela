/**
 * The subject kinds of the structure module's records (ADR 0013), registered from its composition
 * file, and the "today" each record is read on: the date in the record's own time zone.
 */
import type { Context } from '../http';
import { defineSubjectKind } from '../ids';
import { type LocalDate, type TimeZone, today } from '../time';

export const legalEntityKind = defineSubjectKind('legal_entity');
export const establishmentKind = defineSubjectKind('establishment');
export const workLocationKind = defineSubjectKind('work_location');

/** Today in a time zone, from the context's clock. */
export const todayIn = (ctx: Context, zone: TimeZone): LocalDate => today(ctx.clock, zone);

/** Whether a record deactivated on `deactivatedOn` is still in use on `on`. */
export const activeOn = (deactivatedOn: LocalDate | null, on: LocalDate): boolean => deactivatedOn === null || on < deactivatedOn;
