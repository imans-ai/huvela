/**
 * What the `results` group registers at boot, called from its composition file: the subject kinds
 * of its records. Its writes use the capabilities of the `runs` group (`huvela.payroll.exchange`,
 * `huvela.payroll.prepare`).
 */
import { subjectKinds } from '../../../kernel/ids';
import { payrollMatchKind, payrollResultKind } from './kinds';

export function registerPayrollResults(): void {
  subjectKinds.register(payrollResultKind, 'payroll');
  subjectKinds.register(payrollMatchKind, 'payroll');
}
