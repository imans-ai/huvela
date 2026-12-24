import { useHuvelaCommand, useHuvelaQuery } from '../../../kernel/screens';
import { CLIMATE_API } from '../surveys/queries';

interface Door {
  readonly kind: 'hr' | 'suggestion' | 'ethics';
  readonly href: string | null;
  readonly address: string | null;
}

export const suggestionTopics = ['work_environment', 'processes', 'benefits', 'facilities', 'other'] as const;
export type Topic = (typeof suggestionTopics)[number];
export const useSpeakUp = () => useHuvelaQuery<{ doors: readonly Door[]; boxOpen: boolean }>(`${CLIMATE_API}/speak-up`);
export const useSubmitSuggestion = () => useHuvelaCommand<{ text: string; topic?: Topic }, { accepted: true }>('POST', `${CLIMATE_API}/suggestions`);
export const useStartSuggestionBox = () => useHuvelaCommand<{ hrContact: string; ethicsAddress: string }, { surveyId: string }>('POST', `${CLIMATE_API}/suggestion-box`);
