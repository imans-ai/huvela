/**
 * The Collective Absence part of operation group `programming`, re-exported by the group's entry.
 *
 * - Commands: `draftCollectiveAbsence`, `submitCollectiveAbsence`, `applyCollectiveAbsence`,
 *   `cancelCollectiveAbsence`; the Request Type `time-off.collective_absence` decides.
 * - Reads: `collectiveAbsences`, `collectiveAbsence` (the per-person preview, then the members).
 * - Port `time-off.collective` (`ports.ts`); events `time-off.collective.applied|cancelled.v1`;
 *   notification `time-off.collective_absence_applied`.
 *
 * Hidden: the population frozen at each period's start; the pack's review or the plain shutdown;
 * the split of the days beyond what a member holds into paid leave; each member written all or
 * nothing and listed once; the regime replay of a member with proportional days; the ledger; the
 * Formalities of the whole; who among the members the viewer may see.
 */
export {
  COLLECTIVE_ABSENCE_TYPE, applyCollectiveAbsence, cancelCollectiveAbsence, collectiveAbsenceRequestType, draftCollectiveAbsence, submitCollectiveAbsence,
} from './collective';
export type { ApplyResult, CollectiveInput, CollectiveResult } from './collective';
export { collectiveAbsence, collectiveAbsences } from './reads';
export type { CollectiveDetail, CollectiveMemberView, CollectiveScopeItem, CollectiveSummary } from './reads';
export { collectiveApplied, collectiveCancelled } from './events';
export { collectiveAppliedType } from './notices';
export { BLACKOUTS_PAGE, COLLECTIVE_LIST_PAGE, blackoutKind, collectiveAbsenceKind, collectivePage } from './kinds';
export { registerCollectiveAbsences } from './registration';
export { COLLECTIVE_SCOPES, COLLECTIVE_STATES, MEMBER_OUTCOMES } from './schema';
export type { CollectiveScope, CollectiveState, MemberOutcome } from './schema';
export * as collectiveInputs from './inputs';
