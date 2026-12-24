/**
 * The subject kinds of the `payroll` area's Payroll Run records (ADR 0013), registered from
 * the `runs` group's composition file, and the day "today" means for its reads.
 */
import type { Context, OperationContext } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const payrollRunKind = defineSubjectKind('payroll_run');
export const payrollEngagementKind = defineSubjectKind('payroll_engagement');
export const payrollEntryKind = defineSubjectKind('payroll_entry');
export const payrollMappingKind = defineSubjectKind('payroll_input_mapping');
export const payrollPackageKind = defineSubjectKind('payroll_package');
/** The rows of a run's Input Set as the access log names them. */
export const payrollInputLineKind = defineSubjectKind('payroll_input_line');
export const payrollInputFactKind = defineSubjectKind('payroll_input_fact');

/** The Request Type of a run revision's approval. */
export const RUN_APPROVAL_REQUEST = 'payroll.run_approval';

/** The pages, for links in cases. */
export const RUN_BOARD_PAGE = '/huvela/payroll';
export const runPage = (runId: string) => `/huvela/payroll/runs/${runId}`;

/** "Today" for the area's reads: the UTC date, as access decides authority. */
export const payrollToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);

/** The actor's stable id, as stored in `*_by` columns. */
export const actorId = (ctx: OperationContext): string => (ctx.actor.kind === 'user' ? ctx.actor.userId : ctx.actor.principalId);
