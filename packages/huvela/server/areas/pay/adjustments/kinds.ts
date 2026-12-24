/**
 * The subject kinds of the group's records (ADR 0013), registered from its composition file, and
 * the names its Request Type and Watched Stream go by.
 */
import type { Context } from '../../../kernel/http';
import { defineSubjectKind } from '../../../kernel/ids';
import { type LocalDate, TimeZone, today } from '../../../kernel/time';

export const collectiveAdjustmentKind = defineSubjectKind('pay_collective_adjustment');
export const lapsedClauseKind = defineSubjectKind('pay_lapsed_clause');

/** The Request Type of a Collective Adjustment. */
export const ADJUSTMENT_REQUEST = 'pay.collective_adjustment';

/** The reference Access Profile whose holders decide the HR stage (the people area's HR profile). */
export const HR_PROFILE = 'hr_generalist';

/** The Host Permission every command and read of the group needs. */
export const ADJUSTMENT_PERMISSION = 'huvela.pay.manage';

/**
 * The capability the rows are read under: the Grant over pay the payroll analyst, the payroll
 * approver and the administrator hold, with the class `compensation` for the amounts.
 */
export const ROWS_CAPABILITY = 'huvela.pay.view';

/** The reason of the Movements an adjustment applies. */
export const ADJUSTMENT_REASON = 'collective_adjustment';

/** "Today" for the group's rules: the UTC date, as the base group reads it. */
export const adjustmentToday = (ctx: Context): LocalDate => today(ctx.clock, TimeZone.utc);
