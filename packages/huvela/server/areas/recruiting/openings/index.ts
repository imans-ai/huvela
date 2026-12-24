/**
 * Operation group `openings` of the `recruiting` area, server side (ADR 0071, ADR 0174),
 * re-exported by the area's entry point.
 *
 * Commands: `openOpening` (on an authorised requisition, from a Pipeline Template, with the lead
 * recruiter and the requisition's hiring manager), `changeTeam` (the whole team; memberships are
 * dated), `saveStages` (add, rename, reorder, retire; a stage keeps its kind; the pipeline revision
 * rises), `saveCriteria` (requirements and assessed criteria, checked by the Country Pack, with a
 * competency reference through `recruiting.competencies`), `pauseOpening`, `resumeOpening`,
 * `closeOpening`, `cancelOpening`.
 *
 * Queries: `openings` (inside the actor's Grants, and those whose team they are on), `opening`,
 * `myOpenings` (the team's lens), `recruitingWorklist`, `teamCandidates` (the pickers).
 *
 * Access: the hiring team is the Involvement Rule `recruiting.hiring_team` under
 * `huvela.recruiting.participate`, with the memberships of `hiringTeamMembers`; it reaches the
 * team's Openings and nothing else. Grants reach Openings by `scopesOf`; a confidential Opening
 * only through a Grant for `huvela.recruiting.confidential_view` or its team, and it publishes no
 * event.
 *
 * Ports: `recruiting.competencies` (`registerCompetencies`), `recruiting.selectionRules` (packs).
 * Events `recruiting.opening.opened.v1`, `recruiting.opening.closed.v1`.
 *
 * Hidden: the copy of a template's stages, team dating, pipeline revisions, the filled status read
 * from the requisition's Slots, confidentiality in every read.
 */
export { CRITERION_KINDS, MAX_CRITERIA, OPENING_STATES, TEAM_ROLES, canMove, isLive, stagePlan, teamChange, teamProblem } from './domain/model';
export type { CriterionKind, MemberLine, OpeningState, TeamProblem, TeamRole } from './domain/model';
export { cancelOpening, changeTeam, closeOpening, openOpening, pauseOpening, resumeOpening, saveCriteria, saveDecisionRight, saveStages } from './openings';
export { publicationChecklist, publicationChecklists } from './publication';
export type { CriteriaResult, CriterionInput, OpenOpeningInput, OpeningResult, StageInput } from './openings';
export { myOpenings, opening, openings, recruitingWorklist, teamCandidates } from './reads';
export type {
  CriterionView, OpeningAction, OpeningDetail, OpeningFilter, OpeningStageView, OpeningSummary, RecruitingWorklist, TeamMemberView, WorklistRequisition,
} from './reads';
export { HIRING_TEAM_RULE, openingKind, openingSeries } from './kinds';
export { openingClosed, openingOpened } from './events';
export { hiringTeamMembers, registerOpenings } from './registration';
export * as openingsInputs from './inputs';
export { careersPreview, internalPostingScope, internalPostings, postingsForOpening, publishPosting, savePostingDraft, unpublishPosting } from './postings';
export { bindInterviewKit as bindKit } from '../evaluation/bindings';
