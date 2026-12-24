/**
 * The Collective Absence part of operation group `programming`, client side: its queries and
 * commands, the form, the members list and the picture's logic. Re-exported by the group's entry.
 */
export { useApplyCollective, useCancelCollective, useCollectiveAbsence, useCollectiveAbsences, useSaveCollective, useSubmitCollective } from './queries';
export { OUTCOME_COLOR, STATE_COLOR as COLLECTIVE_STATE_COLOR, calendarDays, memberGroups, nextDay, pictureLanes } from './logic';
export type { PictureWords } from './logic';
export type {
  ApplyResult, CollectiveBody, CollectiveDetail, CollectiveIssue, CollectiveIssueLevel, CollectiveMember, CollectiveResult, CollectiveScope,
  CollectiveScopeItem, CollectiveState, CollectiveSummary, DatedPeriod, MemberOutcome,
} from './types';
export { default as CollectiveForm } from './CollectiveForm.vue';
export { default as CollectiveMembers } from './CollectiveMembers.vue';
