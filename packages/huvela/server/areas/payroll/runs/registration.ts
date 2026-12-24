/**
 * What the `payroll` area registers at boot that is not a group's port: the subject kinds of the
 * Payroll Run and the capabilities the access module needs for reads and writes about people. Every
 * payroll capability is Grant-only in effect: the self rule and the reporting line reach nothing of
 * payroll (a manager sees nothing of pay); the person's own statements are reached under the
 * `statements` group's own codes.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import {
  payrollEngagementKind, payrollEntryKind, payrollInputFactKind, payrollInputLineKind, payrollMappingKind, payrollPackageKind, payrollRunKind,
} from './kinds';

export function registerPayrollRuns(): void {
  for (const kind of [payrollRunKind, payrollEngagementKind, payrollEntryKind, payrollMappingKind, payrollPackageKind, payrollInputLineKind, payrollInputFactKind]) {
    subjectKinds.register(kind, 'payroll');
  }
  registerCapability('huvela.payroll.view', { owner: 'payroll', self: 'none', manager: 'none' });
  registerCapability('huvela.payroll.prepare', { owner: 'payroll', self: 'none', manager: 'none' });
  registerCapability('huvela.payroll.approve', { owner: 'payroll', self: 'none', manager: 'none' });
  registerCapability('huvela.payroll.exchange', { owner: 'payroll', self: 'none', manager: 'none' });
  registerCapability('huvela.payroll.waive', { owner: 'payroll', self: 'none', manager: 'none' });
}
