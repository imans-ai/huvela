/**
 * Operation group `authorisations` of the `pay` area, server side: Deduction Authorisations, Payees
 * and Opposition Records. Re-exported by the area's entry point.
 *
 * - `recordAuthorisation` (refused without a legal basis and the evidence it needs),
 *   `revokeAuthorisation`, `savePayee`, `recordOpposition` and `withdrawOpposition` (one step, no
 *   approval, by HR or the worker; an opposition stops the clause's deductions from its day).
 * - `authorisations`: the state of authorisations on a date (stable, no access projection).
 * - Screens: `authorisationList` (`payroll_restricted`), `oppositionList` (`protected`).
 *
 * Hidden: the rules of each basis, the state on a date, the effect of an opposition, the masking of
 * a Payee's account.
 */
export {
  authorisationList, authorisationViews, authorisations, oppositionList, oppositionViews, recordAuthorisation, recordOpposition, revokeAuthorisation, savePayee,
  withdrawOpposition,
} from './authorisations';
export { planAdhesionReference, recordPlanAdhesion } from './authorisations';
export type { AuthorisationOnDate, AuthorisationView, OppositionView, PlanAdhesion, RecordAuthorisationInput, RecordOppositionInput, SavePayeeInput } from './authorisations';
export { authorisationKind, oppositionKind } from './kinds';
export { registerPayAuthorisations } from './registration';
export { AUTHORISATION_STATES, BASES, BASIS_RULES, LIMIT_KINDS, OPPOSITION_CHANNELS, checkBasis, stateOn } from './domain/basis';
export type { AuthorisationState, Basis, LimitKind, OppositionChannel } from './domain/basis';
export * as payAuthorisationsInputs from './inputs';
