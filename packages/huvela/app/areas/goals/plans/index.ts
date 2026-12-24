/**
 * Operation group `plans` of the `goals` area, client side, re-exported by the area's client entry
 * (`app/areas/goals/index.ts`). Never imports `server/`.
 *
 * - Screens: `MyGoalsScreen` (`/huvela/me/goals`), `GoalScreen` (the shared detail behind
 *   `/huvela/me/goals/[id]` and `/huvela/goals/[id]`), `CollectiveGoalsScreen` (`/huvela/goals`).
 * - Components: `GoalCard` (a goal with its progress, or "not measured"), `GoalForm` (draft or
 *   edit, with update-sourced Key Results), `AudienceForm`, `CancelGoalForm`.
 * - Composables: `useMyGoals`, `useGoal`, `useCollectiveGoals`, `usePersonGoals`, `useDraftGoal`,
 *   `useEditGoal`, `useGoalActions`.
 * - The Person Record tab `goals.person_goals`, registered with the people area's frame; the server
 *   rule registered under the same id lists it.
 */
import { registerRecordTab } from '../../people';
import GoalsTab from './GoalsTab.vue';

/** The id of the Person Record tab; the server rule registered under the same id lists it. */
export const GOALS_TAB = 'goals.person_goals';

registerRecordTab({ id: GOALS_TAB, labelKey: 'huvela.goals.plans.tab.label', order: 65, component: GoalsTab });

export { useCollectiveGoals, useDraftGoal, useEditGoal, useGoal, useGoalActions, useMyGoals, usePersonGoals } from './queries';
export { draftInput, draftableCycles, formatMeasure, goalFieldOf, goalState, groupByOwner, lineProgressPercent, progressPercent } from './model';
export type { GoalCard as GoalCardView, GoalDetail, GoalState, GoalStatus, KeyResultView, MyGoals, OwnerKind, Visibility } from './model';
export { default as AudienceForm } from './AudienceForm.vue';
export { default as CancelGoalForm } from './CancelGoalForm.vue';
export { default as CollectiveGoalsScreen } from './CollectiveGoalsScreen.vue';
export { default as GoalCard } from './GoalCard.vue';
export { default as GoalForm } from './GoalForm.vue';
export { default as GoalScreen } from './GoalScreen.vue';
export { default as GoalsTab } from './GoalsTab.vue';
export { default as MyGoalsScreen } from './MyGoalsScreen.vue';
