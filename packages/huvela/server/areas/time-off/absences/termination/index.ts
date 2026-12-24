/**
 * The termination part of operation group `absences` of the `time-off` area, re-exported by the
 * group's entry.
 *
 * - Reactions, registered by `registerTerminationEffects`: an applied termination withdraws the
 *   requests still waiting past the last day, cancels the approved time off after it and ends a
 *   running absence on it, the ledger following; a cancelled termination or a reinstatement makes
 *   that restorable.
 * - Worklist: `terminationWorklist`, `restoreAfterTermination`, `dismissTerminationEffect`.
 *
 * Hidden: the last day from the Movement, the system write path, the idempotent effects, what is
 * left `blocked` by a closed period.
 */
export { TERMINATED, afterTermination, afterTerminationUndone } from './reaction';
export type { AppliedTermination } from './reaction';
export { dismissTerminationEffect, restoreAfterTermination, terminationWorklist } from './worklist';
export type { TerminationEffectResult, TerminationEffectView } from './worklist';
export { terminationEffectKind } from './kinds';
export { registerTerminationEffects } from './registration';
export { TERMINATION_ACTIONS, TERMINATION_EFFECT_STATES, TERMINATION_SUBJECTS } from './schema';
export type { TerminationAction, TerminationEffectState, TerminationSubject } from './schema';
export * as terminationInputs from './inputs';
