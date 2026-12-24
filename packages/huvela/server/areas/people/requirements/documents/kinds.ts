/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, the
 * Permissions its reads and writes use, and the day "today" means for its reads.
 */
import type { Context } from '../../../../kernel/http';
import { defineSubjectKind } from '../../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../../kernel/time';

export const documentTypePolicyKind = defineSubjectKind('document_type_policy');
export const documentRequirementKind = defineSubjectKind('document_requirement');

/** Saving policies and requirements (People settings). */
export const CONFIGURE = 'huvela.people.configure';
/** Reading requirement states and completeness about others. */
export const VIEW = 'huvela.people.view';
/** Reviewing uploads and asking for missing documents. */
export const MANAGE = 'huvela.people.manage';
/** A person's own requirements. */
export const SELF = 'huvela.self.use';
/** A manager's completeness flags of their reports. */
export const TEAM = 'huvela.team.use';

/** "Today" for the group's reads: the UTC date, as access decides authority. */
export const requirementsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
