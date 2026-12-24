/**
 * Operation group `rewards` of the `compensation` area, client side: its composables and
 * components, re-exported by the area's client entry (`app/areas/compensation/index.ts`). Never
 * imports `server/`.
 */
import TotalReward from './TotalReward.vue';
import ElectionForm from './ElectionForm.vue';

export { default as ChoiceWorkspace } from './ChoiceWorkspace.vue';
export { ElectionForm, TotalReward };

export const electionSection = {
  id: 'compensation.benefit_choice', order: 5,
  permissions: ['huvela.benefit_choices.elect', 'huvela.compensation.read'], component: ElectionForm,
} as const;

export const totalRewardSection = {
  id: 'compensation.total_reward',
  order: 10,
  permissions: ['huvela.total_reward.view_own', 'huvela.compensation.read'],
  component: TotalReward,
} as const;
