/**
 * Operation group `moderation` of the `intranet` area, client side: the Content Report and appeal
 * slideovers for readers, and the moderators' queue and case composables. Re-exported by the area's
 * client entry. Never imports `server/`.
 */
export { useAppeal, useCaseCommands, useEndRestriction, useModerationCase, useModerationQueue, useReport, useRestrictionCommands } from './queries';
export type { ReportInput, RestrictInput } from './queries';
export { APPEAL_OUTCOMES, FIRST_OUTCOMES, REPORT_REASONS, RESTRICTION_REASONS } from './types';
export type { AuthorCaseView, CaseState, CaseView, HoldReason, Outcome, QueueFilter, QueueItem, QueueView, ReportReason, ReportResult, RestrictionReason, RestrictionView } from './types';
export { default as AppealSlideover } from './AppealSlideover.vue';
export { default as DecisionSlideover } from './DecisionSlideover.vue';
export { default as ReportSlideover } from './ReportSlideover.vue';
export { default as RestrictionSlideover } from './RestrictionSlideover.vue';
export { default as WordListSection } from './WordListSection.vue';
