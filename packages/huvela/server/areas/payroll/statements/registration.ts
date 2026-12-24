/**
 * What the `statements` group registers at boot that is not a port, called from its composition
 * file: its subject kinds and the capabilities the access module reads.
 *
 * - `huvela.payroll.publish`: a Grant only (a manager sees nothing of pay).
 * - `huvela.payroll.view_own`: "My statements", the self rule's read, for workers and former
 *   workers (ADR 0081).
 * - `huvela.payroll.ask`: a question about one's own statement, the self rule's write, for the same
 *   stages.
 */
import { registerCapability } from '../../../kernel/access';
import { subjectKinds } from '../../../kernel/ids';
import { ASK, PUBLISH, VIEW_OWN, payrollQuestionKind, payrollStatementKind } from './kinds';

export function registerPayrollStatements(): void {
  subjectKinds.register(payrollStatementKind, 'payroll');
  subjectKinds.register(payrollQuestionKind, 'payroll');
  registerCapability(PUBLISH, { owner: 'payroll', self: 'none', manager: 'none' });
  registerCapability(VIEW_OWN, { owner: 'payroll', self: 'read', manager: 'none', stages: ['worker', 'former'] });
  registerCapability(ASK, { owner: 'payroll', self: 'write', manager: 'none', stages: ['worker', 'former'] });
}
