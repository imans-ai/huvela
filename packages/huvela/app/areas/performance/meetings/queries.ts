/**
 * The `meetings` group's reads and commands for the screens: one composable per route of
 * `/api/huvela/ui/performance/one-on-ones`, `/meetings` and `/cadence-health`.
 */
import { type MaybeRefOrGetter, toValue } from 'vue';
import { type HuvelaQuery, useHuvelaCommand, useHuvelaQuery, useScreensFetch } from '../../../kernel/screens';
import type {
  ActionItemState, AgendaReferenceKind, Cadence, CadenceRow, MeetingChanged, MeetingState, MeetingView, SeriesChanged, SeriesKind, SeriesSummary, SeriesView,
} from './types';

const BASE = '/api/huvela/ui/performance';
const id = (value: MaybeRefOrGetter<string>) => encodeURIComponent(toValue(value));

/** The series the viewer is in: live ones first. */
export function useMySeries(): HuvelaQuery<SeriesSummary[]> {
  return useHuvelaQuery<SeriesSummary[]>(`${BASE}/one-on-ones`);
}

/** One series as the viewer's role sees it; another's is "not found". */
export function useSeries(seriesId: MaybeRefOrGetter<string>): HuvelaQuery<SeriesView> {
  return useHuvelaQuery<SeriesView>(() => `${BASE}/one-on-ones/${id(seriesId)}`);
}

/** One Meeting as the viewer's role sees it, with the viewer's own Author Note. */
export function useMeeting(meetingId: MaybeRefOrGetter<string>): HuvelaQuery<MeetingView> {
  return useHuvelaQuery<MeetingView>(() => `${BASE}/meetings/${id(meetingId)}`);
}

/** Dates and cadence health of the series below the viewer (`team`) or covered by their Grant (`organization`). */
export function useCadenceHealth(scope: 'team' | 'organization'): HuvelaQuery<CadenceRow[]> {
  return useHuvelaQuery<CadenceRow[]>(`${BASE}/cadence-health`, { query: { scope } });
}

export interface StartSeriesState {
  kind: SeriesKind;
  relationshipId: string;
  cadence: Cadence;
}

/** Starts a series (a manager series at once; the other kinds are proposed). */
export function useStartSeries() {
  return useHuvelaCommand<StartSeriesState, SeriesChanged>('POST', `${BASE}/one-on-ones`);
}

/** The commands about one series. */
export function useSeriesCommands(seriesId: MaybeRefOrGetter<string>) {
  const base = () => `${BASE}/one-on-ones/${id(seriesId)}`;
  return {
    accept: useHuvelaCommand<Record<string, never>, SeriesChanged>('POST', () => `${base()}/accept`),
    end: useHuvelaCommand<Record<string, never>, SeriesChanged>('POST', () => `${base()}/end`),
    plan: useHuvelaCommand<{ on: string; time: string | null; timeZone: string | null; agendaTopics?: string[] }, MeetingChanged>('POST', () => `${base()}/meetings`),
    saveActionItem: useHuvelaCommand<{ itemId?: string; text?: string; ownerPersonId?: string; dueOn?: string | null; state?: ActionItemState; meetingId?: string | null }, { id: string }>(
      'POST',
      () => `${base()}/action-items`,
    ),
    handover: useHuvelaCommand<{ body: string }, { id: string }>('POST', () => `${base()}/handover`),
    share: useHuvelaCommand<{ withSeriesId: string }, SeriesChanged>('POST', () => `${base()}/share`),
  };
}

/** The commands about one Meeting. */
export function useMeetingCommands(meetingId: MaybeRefOrGetter<string>) {
  const base = () => `${BASE}/meetings/${id(meetingId)}`;
  return {
    saveAgendaItem: useHuvelaCommand<{ itemId?: string; text?: string; reference?: { kind: AgendaReferenceKind; id: string } | null; done?: boolean; remove?: boolean }, { id: string; removed: boolean }>(
      'POST',
      () => `${base()}/agenda`,
    ),
    saveNotes: useHuvelaCommand<{ notes: string | null }, MeetingChanged>('PUT', () => `${base()}/notes`),
    saveAuthorNote: useHuvelaCommand<{ body: string | null }, { id: string | null; version: number }>('PUT', () => `${base()}/author-note`),
    setState: useHuvelaCommand<{ state: MeetingState }, MeetingChanged & { nextMeetingId: string | null }>('POST', () => `${base()}/state`),
  };
}

/** Downloads a Meeting as an `.ics` file (the date and a link, no content). */
export function useMeetingCalendarFile() {
  const fetcher = useScreensFetch();
  return async (meetingId: string): Promise<boolean> => {
    try {
      const file = await fetcher(`${BASE}/meetings/${encodeURIComponent(meetingId)}/ics`) as { fileName: string; content: string };
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob([file.content.replace('URL:/', `URL:${window.location.origin}/`)], { type: 'text/calendar' }));
      link.download = file.fileName;
      link.click();
      URL.revokeObjectURL(link.href);
      return true;
    }
    catch {
      return false;
    }
  };
}
