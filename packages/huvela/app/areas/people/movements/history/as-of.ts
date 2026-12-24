/**
 * A career history read on one day: the ticks of the "as of" scrubbers and what was in force on the
 * day chosen. Pure: no Nuxt or Vue runtime import.
 *
 * Everything here comes from the history read the viewer already received, so a record read at a
 * past date shows only what the viewer may see today about that date: a fact group the viewer may
 * not read stays a placeholder, and no date reveals more than today's access.
 *
 * - `changeTicks`: the days a relationship's facts change (any lane's period starts), for the
 *   Movement form's effective date, so the author sees what sits before and after the date.
 * - `movementTicks`: the days of a Person's Movements, for the Person Record's date.
 * - `factsOn`: the header's facts (status, assignment, work setting) of each relationship in force
 *   on a day.
 * - `entriesUntil` and `around`: a chapter's entries up to a day, and the changes on, before and
 *   after it.
 */
import type { AsOfTick } from '../../../../kernel/visual';
import { labelText } from './lanes';
import type { CareerHistoryView, HistoryChapter, HistoryEntry } from './types';

type Translate = (key: string, params?: Record<string, unknown>) => string;

const H = 'huvela.people.movements_history.as_of';

/** Ticks on the same day become one, their labels joined in order. */
function merged(items: readonly AsOfTick[]): AsOfTick[] {
  const byDate = new Map<string, string[]>();
  for (const item of items) {
    const labels = byDate.get(item.date) ?? [];
    if (!labels.includes(item.label)) labels.push(item.label);
    byDate.set(item.date, labels);
  }
  return [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, labels]) => ({ date, label: labels.join(' · ') }));
}

/** The days a relationship's facts change: each lane's period start, named by its fact groups; the first day is the start. */
export function changeTicks(chapter: HistoryChapter, t: Translate): AsOfTick[] {
  const starts = chapter.lanes.flatMap(lane => lane.periods
    .filter(period => period.from !== chapter.start)
    .map(period => ({ date: period.from, label: t(lane.labelKey) })));
  return merged([{ date: chapter.start, label: t(`${H}.start`) }, ...starts]);
}

const movementLabel = (entry: Extract<HistoryEntry, { source: 'movement' }>, t: Translate): string => {
  const type = t(`huvela.people.movements_engine.types.${entry.type}`);
  return entry.correction ? t('huvela.people.movements_engine.correction_of', { type }) : type;
};

/** The days of a Person's Movements across their relationships (cancelled ones left out), named by their type. */
export function movementTicks(view: CareerHistoryView, t: Translate): AsOfTick[] {
  return merged(view.chapters.flatMap(chapter => chapter.entries.flatMap(entry =>
    entry.source === 'movement' && entry.state !== 'cancelled' ? [{ date: entry.date, label: movementLabel(entry, t) }] : [])));
}

/** The first day of the earliest relationship, or `null` when there is none. */
export const firstDay = (view: CareerHistoryView): string | null =>
  view.chapters.map(chapter => chapter.start).sort()[0] ?? null;

/** The fact groups the record header shows on a day, in this order. */
export const HEADER_LANES = ['status', 'assignment', 'work_setting'] as const;

export interface FactOnDay {
  readonly code: string;
  readonly label: string;
  /** The value in words; `null` when the viewer may not read the group (a placeholder). */
  readonly value: string | null;
}

export interface RelationshipOnDay {
  readonly relationshipId: string;
  readonly legalEntity: string;
  readonly kind: HistoryChapter['kind'];
  readonly facts: readonly FactOnDay[];
}

const covers = (from: string, to: string | null, date: string) => from <= date && (to === null || date < to);

/** The relationships in force on `date` and their header facts on it (a period's `to` is its first day out). */
export function factsOn(view: CareerHistoryView, date: string, t: Translate, locale?: string): RelationshipOnDay[] {
  return view.chapters
    .filter(chapter => chapter.start <= date && (chapter.end === null || date <= chapter.end))
    .map(chapter => ({
      relationshipId: chapter.relationshipId,
      legalEntity: chapter.legalEntity.name,
      kind: chapter.kind,
      facts: HEADER_LANES.flatMap((code) => {
        const lane = chapter.lanes.find(item => item.code === code);
        const period = lane?.periods.find(item => covers(item.from, item.to, date));
        if (!lane || !period) return [];
        const hidden = lane.hidden || period.hidden;
        return [{ code, label: t(lane.labelKey), value: hidden ? null : labelText(period.label, t, locale) || '—' }];
      }),
    }));
}

/** A chapter's entries on or before `date`; all of them for today (`null`). */
export function entriesUntil(entries: readonly HistoryEntry[], date: string | null): HistoryEntry[] {
  return date === null ? [...entries] : entries.filter(entry => entry.date <= date);
}

/** What changes on `date`, the last change before it and the first after it. */
export function around(ticks: readonly AsOfTick[], date: string): { on: AsOfTick | null; before: AsOfTick | null; after: AsOfTick | null } {
  const sorted = [...ticks].sort((a, b) => a.date.localeCompare(b.date));
  return {
    on: sorted.find(tick => tick.date === date) ?? null,
    before: sorted.filter(tick => tick.date < date).at(-1) ?? null,
    after: sorted.find(tick => tick.date > date) ?? null,
  };
}
