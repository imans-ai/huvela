/**
 * The subject kinds of the approvals module's records (ADR 0013), registered from its composition
 * file, and the "today" authority is evaluated on.
 */
import type { Context } from '../http';
import { defineSubjectKind } from '../ids';
import { type LocalDate, TimeZone, today } from '../time';

export const approvalCaseKind = defineSubjectKind('approval_case');
export const approvalRouteVersionKind = defineSubjectKind('approval_route_version');
export const approverSubstituteKind = defineSubjectKind('approver_substitute');
/** The demo Request Types' subject: a fictional request that exists only on a demo Organization. */
export const demoRequestKind = defineSubjectKind('approval_demo_request');

/**
 * The date authority is evaluated on: one date for the Organization, in UTC, as the access module
 * does, so an approver and the access rule agree on who manages whom today.
 */
export const approvalsToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
