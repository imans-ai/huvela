/**
 * Operation group `statements` of the `payroll` area, client side: a run's statements panel
 * (publication, withholding, payment evidence, close), "My statements" and the statement viewer,
 * and payroll's Statement Questions, re-exported by the area's client entry
 * (`app/areas/payroll/index.ts`). Never imports `server/`.
 */
export * from './queries';
export * from './types';
export { statementsByYear } from './grouping';
export type { StatementYear } from './grouping';
export { default as MyStatementsList } from './MyStatementsList.vue';
export { default as QuestionsList } from './QuestionsList.vue';
export { default as StatementViewer } from './StatementViewer.vue';
export { default as StatementsPanel } from './StatementsPanel.vue';
