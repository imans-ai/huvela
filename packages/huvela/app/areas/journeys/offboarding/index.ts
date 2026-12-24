/**
 * Operation group `offboarding` of the `journeys` area, client side: the reads and commands of
 * `/api/huvela/ui/journeys/offboarding`, `OffboardingCaseList` (HR's list, an unopened manager's
 * request as a neutral row), `OffboardingCaseView` (the case with its stages, notice timeline and
 * its table twin, assessment, Need-to-know List, Communication, Holdings, Work Hand-over, Exit
 * Conversation and Rehire Note), `OffboardingPlanForm` and `HandoverList`. Never imports `server/`.
 */
export { useOffboardingCase, useOffboardingCases, useOffboardingCommands } from './queries';
export type { CommunicationBody, HandoverBody, OffboardingFilter, PlanBody } from './queries';
export { OFFBOARDING_STATES, STATE_COLORS as OFFBOARDING_STATE_COLORS, caseStages as offboardingStages, noticeEntries, noticeLanes } from './types';
export type {
  CaseSummary as OffboardingCaseSummary, HandoverItemView, NoticeEntry, NoticeView, OffboardingCaseView as OffboardingCaseDetail, OffboardingState,
} from './types';
export { default as OffboardingCaseList } from './OffboardingCaseList.vue';
export { default as OffboardingCaseView } from './OffboardingCaseView.vue';
export { default as OffboardingPlanForm } from './OffboardingPlanForm.vue';
export { default as HandoverList } from './HandoverList.vue';
