/**
 * Operation group `moderation` of the `intranet` area, server side, re-exported by the area's entry
 * point.
 *
 * - `report(ctx, { target, reason, note?, shareWithEthics? })`: a Content Report.
 * - `decide(ctx, { caseId, outcome, reason? })`: the first decision and the decision on an appeal.
 * - `appeal(ctx, { caseId, text })`: the author, once, after a removal.
 * - `handOverToEthics(ctx, { caseId })`: through governance's intake, wired by composition.
 * - `restrictPublishing(ctx, { personId, spaceId?, days, reason, note?, caseId? } | { confirm })`
 *   and `endRestriction(ctx, { id, reason? })`.
 * - Reads: `moderationQueue(ctx, { view?, spaceId? })` and `moderationCase(ctx, { id })`, under
 *   `huvela.intranet.moderate`.
 * - The word list: `wordList`, `saveWordList`, under `huvela.intranet.configure`.
 * - The reference Access Profile `intranet.community_moderator`.
 *
 * Hidden: one case per target, the immediate hiding, the report threshold and its unit rule, which
 * targets the safeguards never touch, the parties and lines excluded from a decision, the one
 * appeal, the second person for an every-Space restriction, the reporter's identity (to moderators
 * only, to the ethics channel only with consent), notices, and each case's retention clock.
 */
export { appeal, decide, handOverToEthics, moderationCase, moderationQueue, report } from './cases';
export { approveModerationAccess, closeModerationAccess, deferModerationNotice, exportSpace, moderationAccessCases, openModerationAccess, readModerationAccess } from './access';
export type { AuthorCaseView, CaseDecisionView, CaseReportView, CaseView, DecideInput, QueueItem, QueueView, ReportInput, ReportResult } from './cases';
export { endRestriction, restrictPublishing } from './restrictions';
export type { RestrictPublishingInput, RestrictionView } from './restrictions';
export { saveWordList, wordList } from './words';
export type { WordListView } from './words';
export { registerModeration } from './registration';
export { COMMUNITY_MODERATOR_PROFILE } from './kinds';
export {
  APPEAL_OUTCOMES, CASE_STATES, FIRST_OUTCOMES, HOLD_REASONS, QUEUE_VIEWS, REPORT_REASONS, REPORT_THRESHOLD, RESTRICTION_MAX_DAYS, RESTRICTION_REASONS,
} from './domain/model';
export type { CaseState, HoldReason, Outcome, QueueFilter, ReportReason, RestrictionReason } from './domain/model';
export * as moderationInputs from './inputs';
