/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const dependantKind = defineSubjectKind('people_dependant');
export const designationKind = defineSubjectKind('people_dependant_designation');

/** "Today" for the group's reads: the UTC date, as access decides authority. */
export const dependantsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);

/** The Request Types of the person's own proposals (Dependants change by request). */
export const DEPENDANT_PROPOSAL = 'people.dependant_proposal';
export const DESIGNATION_PROPOSAL = 'people.designation_proposal';
