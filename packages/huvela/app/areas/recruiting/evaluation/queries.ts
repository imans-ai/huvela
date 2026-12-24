import { type MaybeRefOrGetter, toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';

const BASE = '/api/huvela/ui/recruiting';

interface Candidate {
  readonly candidacyId: string;
  readonly name: string | null;
  readonly number: number;
  readonly opening: { readonly title: string };
}

interface Stage { readonly name: string | null }
export type Answer = string | number | readonly string[] | null;

export interface MyInterview {
  readonly id: string;
  readonly candidate: Candidate;
  readonly startsAt: string;
  readonly timeZone: string;
  readonly state: string;
  readonly mode: string;
  readonly place: string | null;
  readonly link: string | null;
  readonly awaitsOutcome: boolean;
  readonly version: number;
}

interface MyScorecard {
  readonly id: string;
  readonly candidate: Candidate;
  readonly stage: Stage;
  readonly state: string;
  readonly dueOn: string | null;
  readonly roundReleased: boolean;
}

interface Scorecard {
  readonly id: string;
  readonly candidate: Candidate;
  readonly evaluator: { readonly name: string | null };
  readonly stage: Stage;
  readonly mode: 'own' | 'on_behalf';
  readonly state: string;
  readonly open: boolean;
  readonly kit: {
    readonly name: string;
    readonly guidance: string | null;
    readonly questions: readonly { readonly id: string; readonly kind: 'rating' | 'text'; readonly text: string; readonly anchors: string | null }[];
  };
  readonly draft: { readonly answers: Readonly<Record<string, Answer>>; readonly version: number } | null;
}

export const useMyInterviews = () => useHuvelaQuery<MyInterview[]>(`${BASE}/interviews/mine`, { isEmpty: items => items.length === 0 });
export const useRecruitingInterviews = () => useHuvelaQuery<MyInterview[]>(`${BASE}/interviews`, { isEmpty: items => items.length === 0 });
export const useMyScorecards = () => useHuvelaQuery<MyScorecard[]>(`${BASE}/scorecards/mine`, { isEmpty: items => items.length === 0 });
export const useCandidatesToReview = () => useHuvelaQuery<{ id: string; name: string | null; number: number; stageKind: string | null; opening: { title: string } }[]>(`${BASE}/candidacies/to-review`);
export const useScorecardForm = (id: MaybeRefOrGetter<string>) => useHuvelaQuery<Scorecard>(() => `${BASE}/scorecards/${encodeURIComponent(toValue(id))}`);

export function useScorecardActions(id: MaybeRefOrGetter<string>) {
  const path = () => `${BASE}/scorecards/${encodeURIComponent(toValue(id))}`;
  return {
    draft: useHuvelaCommand<{ answers: Record<string, Answer>; draftVersion: number }, { draftVersion: number }>('POST', () => `${path()}/draft`),
    submit: useHuvelaCommand<{ answers: Record<string, Answer>; onBehalf?: { means: 'paper' | 'phone' | 'in_person'; note: string } }, { id: string }>('POST', () => `${path()}/submit`),
  };
}

export function useInterviewActions(id: MaybeRefOrGetter<string>) {
  const path = () => `${BASE}/interviews/${encodeURIComponent(toValue(id))}`;
  const fetcher = useScreensFetch();
  return {
    outcome: useHuvelaCommand<{ outcome: 'held' | 'no_show'; noShowParty?: 'candidate' | 'interviewer' }, { id: string }>('POST', () => `${path()}/outcome`),
    async download() {
      const file = await fetcher(`${path()}/calendar`) as { fileName: string; contentType: string; content: string };
      const url = URL.createObjectURL(new Blob([file.content], { type: file.contentType }));
      const link = document.createElement('a');
      link.href = url;
      link.download = file.fileName;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    },
  };
}

type DecisionOutcome = 'advance_to_offer' | 'reject' | 'hold';

interface Evaluation {
  readonly team: readonly { personId: string; name: string | null }[];
  readonly actions: readonly string[];
  readonly interviews: readonly Omit<MyInterview, 'candidate'>[];
  readonly rounds: readonly {
    readonly id: string;
    readonly version: number;
    readonly state: 'open' | 'released';
    readonly stage: Stage;
    readonly kit: { readonly name: string };
    readonly actions: readonly string[];
    readonly hidden: number;
    readonly scorecards: readonly {
      readonly id: string;
      readonly mine: boolean;
      readonly evaluator: { readonly name: string | null };
      readonly state: string;
      readonly content: { readonly recommendation: string | null; readonly comment: string | null; readonly onBehalf: { readonly means: string } | null; readonly answers: readonly { readonly questionId: string; readonly text: string; readonly value: string | number | null }[] } | null;
    }[];
  }[];
  readonly decideAs: string | null;
  readonly decision: { readonly state: string; readonly outcome?: DecisionOutcome } | null;
  readonly decisions: readonly { readonly id: string; readonly decider: { readonly name: string | null }; readonly outcome: DecisionOutcome; readonly rationale: string | null }[] | null;
}

export const useEvaluation = (id: MaybeRefOrGetter<string>) => useHuvelaQuery<Evaluation>(() => `${BASE}/candidacies/${encodeURIComponent(toValue(id))}/evaluation`);
export const useDecision = () => useHuvelaCommand<{ candidacyId: string; outcome: DecisionOutcome; rationale: string; conflictNote: string; sittingOn: string | null }, { id: string }>('POST', `${BASE}/decisions`);
export const useCloseRound = (id: MaybeRefOrGetter<string>) => useHuvelaCommand<{ reason: string }, { id: string }>('POST', () => `${BASE}/rounds/${encodeURIComponent(toValue(id))}/close`);

export function useEvaluationManagement() {
  return {
    schedule: useHuvelaCommand<{ candidacyId: string; interviewerPersonIds: string[]; startsAt: string; timeZone: string; mode: 'phone' | 'video' | 'on_site'; durationMinutes: number; place: string; link: string }, { id: string; unavailable: string[]; availabilityUnknown: boolean }>('POST', `${BASE}/interviews`),
    request: useHuvelaCommand<{ candidacyId: string; evaluatorPersonIds: string[]; dueOn: string | null }, { roundId: string }>('POST', `${BASE}/scorecards`),
  };
}
