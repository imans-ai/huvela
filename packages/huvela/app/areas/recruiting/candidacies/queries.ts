/**
 * The candidacies, talent and messages groups' reads and commands for the screens: one composable
 * per route.
 */
import type { MaybeRefOrGetter } from 'vue';
import { toValue } from 'vue';
import { useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type {
  BoardView, BulkAction, BulkResult, CandidacyDetail, CandidacyLine, CandidacyResult, DuplicateProposals, EarlierCandidacy, FlagsResult, MessageTemplateView, MessageView,
  OwnCandidacy, PreparedMessage, TalentProfileView,
} from './types';

const BASE = '/api/huvela/ui/recruiting';

export function useBoard(openingId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<BoardView>(`${BASE}/board`, { query: () => ({ openingId: toValue(openingId) }) });
}

export function useCandidacyList(filters: MaybeRefOrGetter<{ openingId: string; state?: string; stageId?: string; notInformed?: boolean; overdue?: boolean; search?: string }>) {
  return useHuvelaQuery<CandidacyLine[]>(`${BASE}/candidacies`, { query: () => ({ ...toValue(filters) }), isEmpty: rows => rows.length === 0 });
}

export function useCandidacy(id: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<CandidacyDetail>(() => `${BASE}/candidacies/${toValue(id)}`);
}

export function usePersonHistory(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<EarlierCandidacy[]>(() => `${BASE}/people/${toValue(personId)}/history`, { isEmpty: rows => rows.length === 0 });
}

export function useTalentProfile(personId: MaybeRefOrGetter<string>) {
  return useHuvelaQuery<TalentProfileView>(() => `${BASE}/talent/${toValue(personId)}`);
}

export function useMessageTemplates() {
  return useHuvelaQuery<MessageTemplateView[]>(`${BASE}/message-templates`, { query: { activeOnly: 'true' } });
}

export function useMyCandidacies() {
  return useHuvelaQuery<OwnCandidacy[]>(`${BASE}/candidacies/mine`, { isEmpty: rows => rows.length === 0 });
}

export function useCandidaciesToReview() {
  return useHuvelaQuery<(CandidacyLine & { opening: { id: string; title: string } })[]>(`${BASE}/candidacies/to-review`, { isEmpty: rows => rows.length === 0 });
}

/** The duplicate proposals for a candidate about to be added. */
export function useCandidateDuplicates() {
  const fetcher = useScreensFetch();
  return async (input: { openingId: string; legalName: string; email?: string; phone?: string }): Promise<DuplicateProposals> =>
    await fetcher(`${BASE}/candidacies/duplicates`, { query: input }) as DuplicateProposals;
}

/** Every command of a Candidacy's screens, by route; `id` names the Candidacy the record commands act on. */
export function useCandidacyCommands(id: MaybeRefOrGetter<string> = '') {
  const of = (action: string) => () => `${BASE}/candidacies/${toValue(id)}/${action}`;
  return {
    add: useHuvelaCommand<Record<string, unknown>, CandidacyResult>('POST', `${BASE}/candidacies`),
    move: useHuvelaCommand<{ stageId: string; reason?: string | null }, CandidacyResult>('POST', of('move')),
    close: useHuvelaCommand<{ reasonId: string; note?: string | null }, CandidacyResult>('POST', of('close')),
    reopen: useHuvelaCommand<{ reason: string }, CandidacyResult>('POST', of('reopen')),
    withdraw: useHuvelaCommand<{ means: string; reasonId?: string | null; note?: string | null }, CandidacyResult>('POST', of('withdrawal')),
    note: useHuvelaCommand<{ candidacyId: string; body: string; visibility: string }, { id: string }>('POST', `${BASE}/notes`),
    prepare: useHuvelaCommand<Record<string, unknown>, PreparedMessage>('POST', `${BASE}/messages`),
    cannotInform: useHuvelaCommand<{ candidacyId: string; reason: string }, { id: string; version: number }>('POST', `${BASE}/messages/cannot-inform`),
    hold: useHuvelaCommand<{ reason: string; reviewOn?: string | null }, FlagsResult>('POST', of('hold')),
    release: useHuvelaCommand<Record<string, never>, FlagsResult>('POST', of('release')),
    waiting: useHuvelaCommand<{ waiting: boolean }, FlagsResult>('POST', of('waiting')),
  };
}

/** What a bulk call sends: the action, its parameters and each Candidacy with the version last read. */
export interface BulkRequest {
  readonly action: BulkAction;
  readonly items: readonly { readonly id: string; readonly version: number }[];
  readonly preview?: boolean;
  readonly stageId?: string | null;
  readonly reason?: string | null;
  readonly reasonId?: string | null;
  readonly note?: string | null;
  readonly reviewOn?: string | null;
  readonly templateId?: string | null;
  readonly channel?: string | null;
  readonly tag?: string | null;
}

/** One action over many Candidacies; with `preview: true`, the preflight that writes nothing. */
export function useBulkCandidacies() {
  return useHuvelaCommand<BulkRequest, BulkResult>('POST', `${BASE}/candidacies/bulk`);
}

/** Retracting a note and recording a Message as sent, which act on records of their own. */
export function useNoteRetraction(noteId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ reason: string }, { id: string }>('POST', () => `${BASE}/notes/${toValue(noteId)}/retract`);
}

export function useRecordSent(messageId: MaybeRefOrGetter<string>) {
  return useHuvelaCommand<{ channel?: string | null }, MessageView>('POST', () => `${BASE}/messages/${toValue(messageId)}/sent`);
}

export function useTalentCommands(personId: MaybeRefOrGetter<string>) {
  const of = (action: string) => () => `${BASE}/talent/${toValue(personId)}/${action}`;
  return {
    profile: useHuvelaCommand<Record<string, unknown>, TalentProfileView>('POST', of('profile')),
    tags: useHuvelaCommand<{ tags: readonly string[] }, TalentProfileView>('POST', of('tags')),
    cv: useHuvelaCommand<{ file: { name: string; content: string } }, TalentProfileView>('POST', of('cv')),
  };
}
