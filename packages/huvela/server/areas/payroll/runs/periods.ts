/**
 * The `payroll` area as a period owner (ADR 0006, ADR 0052): one `payroll_inputs` lock per
 * approved run revision, over the readings of its Input Set; reopened when the processor refuses
 * a package or the approval is revoked. Reopening needs `huvela.payroll.reopen`.
 */
import { definePeriodOwner } from '../../../kernel/periods';

export const payrollPeriods = definePeriodOwner({ owner: 'payroll', reopenPermission: 'huvela.payroll.reopen' });

/** The kind of lock an approved run takes. */
export const INPUTS_LOCK = 'payroll_inputs';
