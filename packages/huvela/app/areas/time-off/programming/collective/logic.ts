/**
 * The pure logic of the Collective Absence and Blackout Period screens: the picture of the year as
 * two lanes of LaneTimeline segments (each Collective Absence's periods, each Blackout Period with
 * its effect told by a pattern and a word), the members grouped by what happens to them, and the
 * badge colours. No Vue or Nuxt runtime import; words come from the page.
 */
import type { Lane, LaneSegment } from '../../../../kernel/visual';
import type { BlackoutView } from '../blackouts/types';
import type { CollectiveMember, CollectiveState, CollectiveSummary, DatedPeriod } from './types';

/** The day after a date, as `YYYY-MM-DD`: a segment's `to` is the first day it no longer holds. */
export function nextDay(date: string): string {
  return new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + 1)).toISOString().slice(0, 10);
}

/** Calendar days of some periods, both ends included. */
export function calendarDays(periods: readonly DatedPeriod[]): number {
  return periods.reduce((sum, period) => sum + Math.round((Date.parse(`${period.endsOn}T00:00:00Z`) - Date.parse(`${period.startsOn}T00:00:00Z`)) / 86_400_000) + 1, 0);
}

export const STATE_COLOR: Readonly<Record<CollectiveState, 'neutral' | 'info' | 'success' | 'warning' | 'error'>> = {
  draft: 'neutral',
  pending: 'warning',
  approved: 'info',
  applied: 'success',
  rejected: 'error',
  cancelled: 'neutral',
};

export const OUTCOME_COLOR: Readonly<Record<CollectiveMember['outcome'], 'neutral' | 'success' | 'warning' | 'error'>> = {
  include: 'success',
  included: 'success',
  exclude: 'neutral',
  excluded: 'neutral',
  failed: 'error',
};

/** The members by what happens to them: in, out (with the pack's reason), failed; each by name. */
export function memberGroups(members: readonly CollectiveMember[]): { readonly in: readonly CollectiveMember[]; readonly out: readonly CollectiveMember[]; readonly failed: readonly CollectiveMember[] } {
  const byName = (a: CollectiveMember, b: CollectiveMember) => (a.personName ?? '').localeCompare(b.personName ?? '');
  return {
    in: members.filter(member => member.outcome === 'include' || member.outcome === 'included').sort(byName),
    out: members.filter(member => member.outcome === 'exclude' || member.outcome === 'excluded').sort(byName),
    failed: members.filter(member => member.outcome === 'failed').sort(byName),
  };
}

/** The words the picture needs, from the page's copy. */
export interface PictureWords {
  readonly collectiveLane: string;
  readonly blackoutLane: string;
  readonly state: (state: CollectiveState) => string;
  readonly effect: (effect: BlackoutView['effect']) => string;
  readonly scope: (name: string | null) => string;
}

/**
 * The year as two lanes: the Collective Absences not cancelled (applied ones solid, others dashed,
 * each period a segment linking to the record) and the active Blackout Periods (a block striped, a
 * warning dashed, the effect in the label so colour never carries it alone).
 */
export function pictureLanes(collectives: readonly CollectiveSummary[], blackouts: readonly BlackoutView[], words: PictureWords, href: (id: string) => string): Lane[] {
  const collectiveSegments: LaneSegment[] = collectives
    .filter(item => item.state !== 'cancelled' && item.state !== 'rejected')
    .flatMap(item => item.periods.map((period, index) => ({
      id: `${item.id}:${index}`,
      from: period.startsOn,
      to: nextDay(period.endsOn),
      label: item.name,
      tone: item.state === 'applied' ? 'primary' as const : 'info' as const,
      ...(item.state === 'applied' ? {} : { pattern: 'dashed' as const }),
      details: [words.state(item.state), ...item.scope.map(scope => words.scope(scope.name))],
      href: href(item.id),
    })));
  const blackoutSegments: LaneSegment[] = blackouts
    .filter(item => item.active)
    .map(item => ({
      id: item.id,
      from: item.startsOn,
      to: nextDay(item.endsOn),
      label: `${item.name} · ${words.effect(item.effect)}`,
      tone: 'warning' as const,
      pattern: item.effect === 'block' ? 'striped' as const : 'dashed' as const,
      details: [words.effect(item.effect), words.scope(item.scopeName)],
    }));
  return [
    { id: 'collective', label: words.collectiveLane, segments: collectiveSegments },
    { id: 'blackouts', label: words.blackoutLane, segments: blackoutSegments },
  ];
}
