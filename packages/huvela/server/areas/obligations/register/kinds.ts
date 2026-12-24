/**
 * The subject kinds of the area's records (ADR 0013), registered from its composition file, the
 * Permissions its operations check, its pages, and the day "today" means for its reads.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';
import { noPermission } from './errors';

export const obligationKind = defineSubjectKind('obligation');
export const obligationDefinitionKind = defineSubjectKind('obligation_definition');
export const filerCellKind = defineSubjectKind('obligation_filer_cell');
export const filingRequirementKind = defineSubjectKind('filing_requirement');
export const filingPackageKind = defineSubjectKind('filing_package');
export const externalFilingKind = defineSubjectKind('external_filing');
/** The subject of a recurring obligation and of the generation of its months: a Legal Entity's calendar. */
export const obligationPeriodKind = defineSubjectKind('obligation_period');

export const OBLIGATIONS_VIEW: PermissionCode = 'huvela.obligations.view';
export const OBLIGATIONS_MANAGE: PermissionCode = 'huvela.obligations.manage';
export const OBLIGATIONS_CONFIGURE: PermissionCode = 'huvela.obligations.configure';
export const FILINGS_APPROVE: PermissionCode = 'huvela.filings.approve';

/** The obligations worklist and one obligation's page. */
export const OBLIGATIONS_PAGE = '/huvela/obligations';
export const obligationPage = (id: string) => `/huvela/obligations/${id}`;

/** "Today" for the area's reads and urgency: the UTC date, as the access module decides authority. */
export const obligationsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);

/** Refuses a caller without a Host Permission (Organization settings and Legal-Entity obligations). */
export function requirePermission(ctx: Context, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw noPermission(permission);
}

/** The user id written as who recorded something. */
export function actorId(ctx: Context): string {
  return ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.actsAsUserId ?? ctx.actor.principalId;
}
