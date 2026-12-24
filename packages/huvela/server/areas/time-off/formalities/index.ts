/**
 * Operation group `formalities` of the `time-off` area, server side (ADR 0034): the steps an
 * Absence requires, re-exported by the area's entry point.
 *
 * - The pack lists the steps (`time-off.formalities` port); the group stores each with its due date
 *   counted on the relationship's calendar and explained, and re-lists them after every write to the
 *   absence or its cases: new steps open, moved ones are redated, dropped ones become not applicable,
 *   and a completed filing whose reported facts changed needs rework.
 * - `completeFormality` (HR, locally, with evidence), `waiveFormality`; other areas complete their
 *   acts with `completeFormalityAuthoritatively` under a completer they registered with
 *   `registerFormalityCompleter` (`./ports.ts`).
 * - Reads: `formalitiesOfAbsence`, `formalityWorklist`; overdue is computed when read.
 * - The Agenda Source `time-off.formalities` (family `time_off`).
 * - Events `time-off.formality.completed.v1`, `time-off.formality.reopened.v1`.
 *
 * Hidden: the reconciliation, due-date counting (business days, the roll back to a banking day),
 * the restricted code of a step that reveals health, the fingerprint of a filing.
 */
export { completeFormality, completeFormalityAuthoritatively, waiveFormality } from './commands';
export type { AuthoritativeCompletionInput, CompleteFormalityInput, FormalityResult } from './commands';
export { formalitiesOfAbsence, formalityWorklist } from './reads';
export type { FormalityView, FormalityWorkItem, FormalityWorklist } from './reads';
export { syncAbsenceFormalities } from './sync';
export { formalitiesOfCollective, syncCollectiveFormalities } from './collective';
export type { CollectiveFormalitySubject } from './collective';
export { formalityCompleted, formalityReopened } from './events';
export { formalityKind } from './kinds';
export { FORMALITY_FAMILY, formalitiesAgendaSource } from './agenda';
export { registerTimeOffFormalities } from './registration';
export { COMPLETION_MODES, FORMALITY_STATES, FORMALITY_TIMINGS } from './domain/formalities';
export type { CompletionMode, FormalityState, FormalityTiming } from './domain/formalities';
export * as formalitiesInputs from './inputs';
export * from './handoffs';
export { registerFormalityCompleter } from './ports';
export type { FormalityCompleter } from './ports';
