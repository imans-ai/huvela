/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the day "today" means for its reads.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const statutoryDeclarationKind = defineSubjectKind('people_statutory_declaration');
export const selfIdentificationKind = defineSubjectKind('people_self_identification');
export const quotaEligibilityKind = defineSubjectKind('people_quota_eligibility');
/** A Composition Release of `protectedAggregate`. */
export const protectedReleaseKind = defineSubjectKind('people_protected_release');

/** "Today" for the group's reads: the UTC date, as access decides authority. */
export const protectedToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
