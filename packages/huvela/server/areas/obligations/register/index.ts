/**
 * Operation group `register` of the `obligations` area, server side (ADR 0053), re-exported by the
 * area's entry point.
 *
 * - Commands: `recordAttempt` (deliver with evidence: `claimed`, `document`, `receipt`),
 *   `markNotApplicable`, `waive` (Organization-defined only), `decideReversed` (an obligation
 *   delivered before its trigger was reversed), `startObligationsCalendar` (open the recurring
 *   obligations and keep opening them monthly).
 * - Queries: `worklist` (filters by Legal Entity, Agenda Family, state, urgency, kind and due
 *   window), `obligation` (with its due-date explanation and attempts), `obligationsFor` (a
 *   Person's).
 * - Registration (composition only): `registerProducer` with `defineTrigger` and the `people`
 *   area's `peopleProducer`, `reconcileFacts` for the triggers' subscriptions, `agendaSourceOf` (the
 *   authoritative Agenda Source), the Due Work `generateWork` with `handleGenerate`, and
 *   `registerObligations`. The Journey Actions `payroll.admission_filing`,
 *   `payroll.termination_filing` and `payroll.termination_settlement` (`JOURNEY_ACTIONS`) are
 *   registered by the `journeys` area when it exists.
 *
 * Hidden: due dates on the calendar kernel with their explanation and pins, the deliverer from the
 * "who files" setting, evidence levels and what completes an obligation, lateness at delivery, the
 * reconciliation of what producers report (opening, cancelling, flagging, rescheduling), the
 * generation of recurring obligations, and the months not opened yet answered to the Agenda from
 * the definitions.
 */
export { decideReversed, markNotApplicable, recordAttempt, startObligationsCalendar, waive } from './commands';
export type { ObligationChange, RecordAttemptInput } from './commands';
export { obligation, obligationsFor, worklist } from './reads';
export type { AttemptView, ObligationDetail, ObligationRowView, WorklistQuery } from './reads';
export { defineTrigger, registerProducer, registeredProducers } from './producers';
export type { ProducerDefinition, ProducerReport, ProducerTrigger, SubjectOccurrence } from './producers';
export { PERIODS_PRODUCER, generatePeriod, reconcileFacts } from './opening';
export type { ReconcileReport } from './opening';
export { PEOPLE_PRODUCER, peopleProducer, relationshipFacts } from './people-producer';
export { AGENDA_SOURCE, agendaSourceOf, answeredFamilies } from './agenda-source';
export { handleGenerate, scheduleGeneration, startGeneration } from './work';
export { generateWork } from './work-kinds';
export { JOURNEY_ACTIONS, admissionFilingAction, terminationFilingAction, terminationSettlementAction } from './journey-actions';
export type { JourneyActionDefinition, JourneyActionReversal, JourneyActionStatus } from './journey-actions';
export { obligationFulfilled } from './events';
export { registerObligations } from './registration';
export { OBLIGATIONS_PAGE, obligationKind, obligationPage, obligationPeriodKind } from './kinds';
export { COMPLETION_EVIDENCE, DELIVERERS, EVIDENCE_LEVELS, OBLIGATION_STATES, URGENCIES } from './domain/obligation';
export type { CompletionEvidence, Deliverer, EvidenceLevel, ObligationState, Urgency } from './domain/obligation';
export * as obligationsInputs from './inputs';
