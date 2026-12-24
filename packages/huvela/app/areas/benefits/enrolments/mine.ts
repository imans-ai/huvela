import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';

export interface MyBenefitOffer { quoteToken: string; options: { code: string; name: string }[] }

interface MyBenefits {
  relationships: {
    relationshipId: string;
    date: string;
    canDeclare: boolean;
    transportAddress: { id: string; label: string } | null;
    plans: { id: string; name: string; eligible: boolean; participation: 'scheduled' | 'active' | 'suspended' | 'ended' | null;
      pending: boolean; enrolmentOffer: MyBenefitOffer | null; }[];
    transport: 'uses' | 'waives' | null;
    transportStale: boolean;
    continuations: { id: string; version: number; optionUntil: string; coverageUntil: string | null }[];
  }[];
}

export const useMyBenefits = () => useHuvelaQuery<MyBenefits>('/api/huvela/ui/benefits/me', {
  isEmpty: value => value.relationships.every(row => !row.canDeclare && row.plans.length === 0 && row.transport === null && row.continuations.length === 0),
});

export const useContinuationAnswer = () => useHuvelaCommand<{ offerId: string; answer: 'accepted' | 'declined' }, { id: string }>('PATCH', '/api/huvela/ui/benefits/me/continuation');
