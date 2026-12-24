/**
 * Operation group `rewards` of the `compensation` area, server side: its commands and queries,
 * re-exported by the area's entry point (`server/areas/compensation/index.ts`), which lists one
 * line per group.
 */
export { generateStatements, myTotalReward, statementKind, totalReward, TOTAL_REWARD_PERMISSION } from './statement';
export type { TotalRewardStatement } from './statement';
export { MANAGE_CHOICES, OWN_CHOICES, benefitPrograms, electionKind, lifeEventKind, programKind, publishProgramVersion, saveProgram, windowKind } from './programs';
export { benefitLifeEvents, confirmLifeEvent, declareLifeEvent, openWindow, windowDeadline } from './windows';
export { applyDefaultElections, elections, onWindowDeadline, openWindows, saveElection, submitElection } from './elections';
export { choiceCode, programTermsSchema } from './domain/choice';
export { lifeKinds } from './schema';
export { applyManageChoiceAction, applyOwnChoiceAction, choiceWorkspace, manageChoiceAction, myChoices, ownChoiceAction } from './screens';
