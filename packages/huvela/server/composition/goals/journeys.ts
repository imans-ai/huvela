import { initialStatus, reverseInitial, settlementStatus, startInitial } from '../../areas/goals';
import { registerJourneyAction } from '../../areas/journeys/ports';

export function registerGoalJourneyActions(): () => void {
  const initial = registerJourneyAction({
    key: 'goals.draft_initial', owner: 'goals', statutory: false, params: { templateIds: 'text' },
    start: startInitial, status: initialStatus, reverse: reverseInitial,
  });
  const settle = registerJourneyAction({
    key: 'goals.settle', owner: 'goals', statutory: false, params: {},
    start: async (_ctx, { relationshipId }) => relationshipId,
    status: settlementStatus,
    reverse: async () => 'nothing_to_reverse',
  });
  return () => {
    initial();
    settle();
  };
}
