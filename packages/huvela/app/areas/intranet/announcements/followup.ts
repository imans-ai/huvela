/**
 * The Follow-up List's bar and name list, as pure functions: each person gets one shown state (a
 * qualifier replaces the split it would mislead), the bar has one segment per shown state, and
 * choosing a segment filters the names below. States only: no date, age or order; the names keep
 * the server's order (by name). Pure: no Vue, no Nuxt.
 */
import type { FollowUpPerson, FollowUpView } from './types';

/** What one row shows: a state, or the qualifier that replaces "not opened yet" and "opened, not confirmed". */
export const SHOWN_STATES = [
  'not_opened',
  'opened_not_confirmed',
  'pending',
  'paused',
  'no_sign_in',
  'kiosk_only',
  'told_in_person',
  'confirmed',
  'not_applicable',
] as const;
export type ShownState = (typeof SHOWN_STATES)[number];

type Tone = 'chart-1' | 'chart-2' | 'chart-3' | 'chart-4' | 'chart-5' | 'chart-6' | 'chart-7' | 'comparison';

/** The colour and pattern of each segment: never the colour alone, and nothing reads as a fault. */
export const SHOWN_LOOK: Readonly<Record<ShownState, { readonly tone: Tone; readonly pattern?: 'stripes' | 'dots' | 'cross' }>> = {
  not_opened: { tone: 'chart-2', pattern: 'stripes' },
  opened_not_confirmed: { tone: 'chart-4', pattern: 'dots' },
  pending: { tone: 'chart-2', pattern: 'stripes' },
  paused: { tone: 'comparison', pattern: 'cross' },
  no_sign_in: { tone: 'chart-7', pattern: 'dots' },
  kiosk_only: { tone: 'chart-3', pattern: 'cross' },
  told_in_person: { tone: 'chart-5' },
  confirmed: { tone: 'chart-1' },
  not_applicable: { tone: 'comparison' },
};

/** The state a row shows. */
export function shownState(person: Pick<FollowUpPerson, 'state' | 'qualifier'>): ShownState {
  return person.qualifier ?? person.state;
}

/** The copy key of a shown state. */
export const shownLabelKey = (state: ShownState) => `huvela.intranet.announcements.follow_up.states.${state}`;

/**
 * The segments of the bar, in a fixed order, each with its count. The split appears only when the
 * list may show it; "pending" appears when the split is withheld, or for people whose request was
 * published without it. The terminal states are always there, with their zero.
 */
export function followUpSegments(view: Pick<FollowUpView, 'detail' | 'people'>): { key: ShownState; count: number }[] {
  const counts = new Map<ShownState, number>(SHOWN_STATES.map(state => [state, 0]));
  for (const person of view.people) {
    const state = shownState(person);
    counts.set(state, (counts.get(state) ?? 0) + 1);
  }
  const always: readonly ShownState[] = view.detail ? ['not_opened', 'opened_not_confirmed', 'told_in_person', 'confirmed', 'not_applicable'] : ['pending', 'told_in_person', 'confirmed', 'not_applicable'];
  return SHOWN_STATES
    .filter(state => always.includes(state) || (counts.get(state) ?? 0) > 0)
    .map(state => ({ key: state, count: counts.get(state) ?? 0 }));
}

/** The names of one chosen segment, or everyone, in the server's order. */
export function followUpNames(people: readonly FollowUpPerson[], chosen: string | null): FollowUpPerson[] {
  if (chosen === null) return [...people];
  return people.filter(person => shownState(person) === chosen);
}

/** Whether a string is a shown state (a segment key). */
export function isShownState(value: string | null): value is ShownState {
  return value !== null && (SHOWN_STATES as readonly string[]).includes(value);
}
