/**
 * The subject kind of the group's record (ADR 0013), registered from its composition file, the
 * Request Type key, and the day "today" means for its rules.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const reorganizationKind = defineSubjectKind('people_reorganization');

/** The Request Type of a Reorganization. */
export const REORGANIZATION_REQUEST_TYPE = 'people.reorganization';

/** The Host Permission every Reorganization read and command needs. */
export const REORGANIZATION_PERMISSION = 'huvela.org.manage';

/** "Today" for a plan: the UTC date, as the structure and access read it. */
export const reorganizationToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
