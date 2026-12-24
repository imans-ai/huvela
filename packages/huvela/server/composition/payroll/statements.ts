/**
 * Composition registration of operation group `statements` of the `payroll` area: the subject kinds
 * and capabilities of Pay Statements and questions, the two notifications to the worker, and the
 * subject authorizer through which the documents kernel asks payroll who may read a statement's
 * Document. Run at boot by `server/composition/payroll.ts`, in the group order.
 */
import { payrollStatementKind, questionAnsweredType, registerPayrollStatements, statementDocumentAccess, statementPublishedType } from '../../areas/payroll';
import { registerSubjectAuthorizer } from '../../kernel/documents';
import { registerNotificationType } from '../../kernel/notifications';

export function register(): void {
  registerPayrollStatements();
  registerNotificationType(statementPublishedType);
  registerNotificationType(questionAnsweredType);
  registerSubjectAuthorizer(payrollStatementKind, statementDocumentAccess);
}
