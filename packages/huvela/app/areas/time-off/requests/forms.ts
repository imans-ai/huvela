/**
 * Pure logic of the request screens, with no Vue or Nuxt runtime import: the form's state and its
 * zod schema (the same shape the route checks), the body it sends, badge colours per state, and the
 * team timeline as lanes, as a count per day and grouped by day (its list twin).
 */
import { z } from 'zod';
import type { Lane } from '../../../kernel/visual';
import type { DayPart, PeriodInput, RequestBody, RequestState, TeamAwayItem, TeamTimeOffView } from './types';

export const DAY_PARTS: readonly DayPart[] = ['full', 'first_half', 'second_half', 'interval'];

export interface RequestFormState {
  absenceTypeCode: string;
  startsOn: string;
  endsOn: string;
  dayPart: DayPart;
  startTime: string;
  endTime: string;
  note: string;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}(?::\d{2})?$/;

export const requestSchema = (translate: (key: string) => string = key => key) => z.object({
  absenceTypeCode: z.string().min(1),
  startsOn: z.string().regex(DATE),
  endsOn: z.string().regex(DATE),
  dayPart: z.enum(['full', 'first_half', 'second_half', 'interval']),
  startTime: z.string(),
  endTime: z.string(),
  note: z.string().max(1000),
}).superRefine((state, context) => {
  if (state.endsOn < state.startsOn) context.addIssue({ code: 'custom', path: ['endsOn'], message: translate('huvela.time_off_requests.form.ends_before_start') });
  if (state.dayPart !== 'full' && state.endsOn !== state.startsOn) context.addIssue({ code: 'custom', path: ['dayPart'], message: translate('huvela.time_off_requests.form.partial_one_day') });
  if (state.dayPart === 'interval' && (!TIME.test(state.startTime) || !TIME.test(state.endTime))) {
    context.addIssue({ code: 'custom', path: ['startTime'], message: translate('huvela.time_off_requests.form.times_required') });
  }
});

export function emptyRequest(today: string, typeCode: string): RequestFormState {
  return { absenceTypeCode: typeCode, startsOn: today, endsOn: today, dayPart: 'full', startTime: '', endTime: '', note: '' };
}

/** The one period of the form, as the route takes it. */
export function periodOf(state: RequestFormState): PeriodInput {
  const single = state.dayPart !== 'full';
  return {
    startsOn: state.startsOn,
    endsOn: single ? state.startsOn : state.endsOn,
    dayPart: state.dayPart,
    ...(state.dayPart === 'interval' ? { startTime: state.startTime, endTime: state.endTime } : {}),
  };
}

export function bodyOf(state: RequestFormState, relationshipId: string | null): RequestBody {
  return {
    ...(relationshipId ? { relationshipId } : {}),
    absenceTypeCode: state.absenceTypeCode,
    periods: [periodOf(state)],
    note: state.note.trim() || null,
  };
}

/** Whether the form has enough for the live check. */
export const previewable = (state: RequestFormState): boolean => requestSchema().safeParse(state).success;

type BadgeColor = 'neutral' | 'primary' | 'success' | 'warning' | 'error' | 'info';

export function stateColor(state: RequestState): BadgeColor {
  if (state === 'approved') return 'success';
  if (state === 'pending') return 'info';
  if (state === 'returned') return 'warning';
  if (state === 'rejected') return 'error';
  return 'neutral';
}

/** One day of the team timeline: who is away that day. */
export interface TeamDay {
  readonly date: string;
  readonly items: readonly TeamAwayItem[];
}

const addDay = (date: string): string => {
  const [year, month, day] = date.split('-').map(Number);
  const next = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, (day ?? 1) + 1));
  return next.toISOString().slice(0, 10);
};

/** The days of a range that have someone away, each with who; a phone shows them as a list. */
export function groupByDay(items: readonly TeamAwayItem[], from: string, to: string): TeamDay[] {
  const days: TeamDay[] = [];
  for (let date = from; date <= to; date = addDay(date)) {
    const away = items.filter(item => item.from <= date && date <= item.to);
    if (away.length > 0) days.push({ date, items: away });
  }
  return days;
}

/** The words the team's lanes need, in the reader's locale. */
export interface TeamLaneWords {
  /** The type's name, or "Away" when the reader may see dates only. */
  away(item: TeamAwayItem): string;
  pending: string;
  partOfDay: string;
  awaitingConfirmation: string;
}

/**
 * The team timeline as lanes: one lane per report, their absences as
 * solid segments (the type only when the reader may see it), their requests waiting for a decision
 * striped, a part of a day and an absence awaiting HR's confirmation said in words. A segment's
 * `to` is the day after its last day, as the lanes count.
 */
export function teamLanes(view: Pick<TeamTimeOffView, 'members' | 'away' | 'pending'>, words: TeamLaneWords): Lane[] {
  return view.members.map(member => ({
    id: member.relationshipId,
    label: member.name,
    segments: [
      ...view.away.filter(item => item.relationshipId === member.relationshipId).map(item => ({
        id: `away:${item.absenceId}:${item.from}`,
        from: item.from,
        to: addDay(item.to),
        label: words.away(item),
        tone: 'info' as const,
        details: [
          ...(item.coverage === 'partial' ? [words.partOfDay] : []),
          ...(item.state === 'reported' ? [words.awaitingConfirmation] : []),
        ],
      })),
      ...view.pending.filter(item => item.relationshipId === member.relationshipId).map(item => ({
        id: `pending:${item.id}`,
        from: item.from,
        to: addDay(item.to),
        label: words.pending,
        tone: 'warning' as const,
        pattern: 'striped' as const,
        href: `/huvela/me/time-off/${item.id}`,
      })),
    ],
  }));
}

/** How many reports are away on each day of a range: the count strip above the lanes, never a threshold. */
export function awayPerDay(items: readonly TeamAwayItem[], from: string, to: string): { readonly date: string; readonly count: number }[] {
  const counts: { date: string; count: number }[] = [];
  for (let date = from; date <= to; date = addDay(date)) {
    counts.push({ date, count: new Set(items.filter(item => item.coverage === 'full_day' && item.from <= date && date <= item.to).map(item => item.relationshipId)).size });
  }
  return counts;
}
