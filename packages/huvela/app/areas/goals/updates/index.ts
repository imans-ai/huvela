/**
 * Operation group `updates` of the `goals` area, client side, re-exported by the area's client
 * entry (`app/areas/goals/index.ts`). Never imports `server/`.
 *
 * - Screens: `TeamGoalsScreen` (`/huvela/team/goals`).
 * - Components: `GoalUpdates` (the updates section of the shared goal detail), `UpdateForm` (post or
 *   correct an update, with the sparkline of each line and the effect of the new value before
 *   saving), `QuickUpdates` (the updates due on My goals), `AttentionList` (the worklist),
 *   `HandoverNoteForm`.
 * - Composables: `useGoalUpdates`, `usePostUpdate`, `useCorrectUpdate`, `useHandoverNote`,
 *   `useTeamGoals`, `useGoalsAttention`.
 * - Home cards `goals.mine` and `goals.team` (`homeCards`, collected by the app).
 */
import { defineHomeCard } from '../../../kernel/screens';
import MineCard from './MineCard.vue';
import TeamCard from './TeamCard.vue';

export const homeCards = [
  defineHomeCard({ id: 'goals.mine', component: MineCard }),
  defineHomeCard({ id: 'goals.team', component: TeamCard }),
];

export { useCorrectUpdate, useGoalUpdates, useGoalsAttention, useHandoverNote, usePostUpdate, useTeamGoals } from './queries';
export { DECLARED_STATUSES, emptyUpdate, isNumeric, previewOf, seriesOf, standing, updateBody, updateFieldOf, updateToForm } from './model';
export type {
  AttentionKind, AttentionRow, DeclaredStatus, GoalUpdatesView, MineCardData, TeamCardData, TeamFlag, TeamGoals, TeamRow, UpdateBody, UpdateFormState, UpdateView,
} from './model';
export { default as AttentionList } from './AttentionList.vue';
export { default as GoalUpdates } from './GoalUpdates.vue';
export { default as HandoverNoteForm } from './HandoverNoteForm.vue';
export { default as QuickUpdates } from './QuickUpdates.vue';
export { default as TeamGoalsScreen } from './TeamGoalsScreen.vue';
export { default as UpdateForm } from './UpdateForm.vue';
