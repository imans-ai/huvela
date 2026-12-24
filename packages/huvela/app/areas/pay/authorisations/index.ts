/**
 * Operation group `authorisations` of the `pay` area, client side: Deduction Authorisations, Payees
 * and Opposition Records. Re-exported by the area's client entry (`app/areas/pay/index.ts`). Never
 * imports `server/`.
 *
 * - `RecordAuthorisationForm` (the legal basis and what it needs), `AuthorisationActionForm`
 *   (revoke, or keep the Payee), `OppositionForm` (record or withdraw an opposition).
 * - `useAuthorisations`, `useOppositions` and the commands behind the forms.
 */
export {
  useAuthorisations, useOppositions, useRecordAuthorisation, useRecordOpposition, useRevokeAuthorisation, useSavePayee, useWithdrawOpposition,
} from './queries';
export { default as AuthorisationActionForm } from './AuthorisationActionForm.vue';
export { default as OppositionForm } from './OppositionForm.vue';
export { default as RecordAuthorisationForm } from './RecordAuthorisationForm.vue';
export { BASES, BASIS_NEEDS, LIMIT_KINDS, OPPOSITION_CHANNELS, authorisationColor } from './types';
export type { AuthorisationState, AuthorisationView, Basis, LimitKind, OppositionChannel, OppositionView } from './types';
