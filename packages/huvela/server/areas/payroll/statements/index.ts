/**
 * Operation group `statements` of the `payroll` area, server side: Pay Statements published by the
 * employer as Documents and opened by the Person in "For me › My statements" through a logged Read
 * Link, Statement Questions, payment evidence, the waivers of publication or payment, and closing a
 * run. Re-exported by the area's entry point.
 *
 * - Commands: `publishStatements`, `withholdStatement`, `recordPayment`, `waiveEvidence`,
 *   `closeRun`; `askStatementQuestion`, `answerStatementQuestion`, `closeStatementQuestion`.
 * - Queries: `runStatements` (payroll), `statementQuestions` (payroll); `myStatements`,
 *   `myStatement`, `openMyStatement` (the Person, workers and former workers).
 * - `statementDocumentAccess`: the subject authorizer of the statements' Documents, registered from
 *   the group's composition file.
 * - Notifications `payroll.statement_published` (mandatory, generic) and
 *   `payroll.question_answered`; events `payroll.statements.published.v1`, `payroll.run.closed.v1`.
 *
 * Hidden: the Document each statement becomes and the version that supersedes it, the held file
 * cleared at publication, the publication fact, who may read a statement's Document.
 */
export {
  answerStatementQuestion, askStatementQuestion, closeRun, closeStatementQuestion, myStatement, myStatements, openMyStatement, publishStatements, recordPayment,
  runStatements, statementDocumentAccess, statementQuestions, waiveEvidence, withholdStatement,
} from './statements';
export type {
  MyQuestionView, MyStatementDetail, MyStatementItem, MyStatementsView, PaymentEvidenceView, PublishStatementsInput, QuestionListItem, RecordPaymentInput,
  RunStatementView, RunStatementsView,
} from './statements';
export { publicationOf } from './domain/publication';
export { ASK as PAYROLL_ASK, MY_STATEMENTS_PAGE, PUBLISH as PAYROLL_PUBLISH, VIEW_OWN as PAYROLL_VIEW_OWN, payrollQuestionKind, payrollStatementKind, runClosed, statementsPublished, vacationEvidenceRecorded } from './kinds';
export { questionAnsweredType, statementPublishedType } from './notices';
export { registerPayrollStatements } from './registration';
export { QUESTION_STATES, STATEMENT_STATES } from './schema';
export type { QuestionState, StatementState } from './schema';
export * as payrollStatementsInputs from './inputs';
