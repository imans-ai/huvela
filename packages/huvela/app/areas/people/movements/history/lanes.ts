/**
 * A career-history chapter as the lanes of a lane timeline. Pure: no Nuxt or Vue runtime import.
 *
 * - One lane per fact group, in the server's order; each period is a segment linking to the
 *   Movement that recorded it. A period the viewer may not read is a placeholder labelled as such;
 *   an imported period says "Imported" and is dashed; a corrected one says "Corrected" and is
 *   striped. Colour and pattern never carry meaning alone.
 * - Each Movement entry is a marker on the lanes of the groups it changed, on its date, labelled
 *   with its reason class (or its type when it has none) and opening the Movement page. What the
 *   entries hold is the server's choice for the audience: with the HR toggle they include
 *   Corrections and cancelled Movements.
 * - The span runs from the relationship's first day to the day after its last, or past today and
 *   past the latest change ahead; the page fits the scale to it and shades what lies after today.
 */
import type { DateRange, Lane, LaneMarker, LaneSegment } from '../../../../kernel/visual';
import { formatMoney } from '../../../../kernel/quantities';
import type { HistoryChapter, HistoryLabel } from './types';

/** A calendar date moved by whole days. */
function addDays(date: string, days: number): string {
  const [year, month, day] = date.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

type Translate = (key: string, params?: Record<string, unknown>) => string;

/** The Movement page. */
export const movementPage = (movementId: string) => `/huvela/people/movements/${movementId}`;

/** A period's words, in the reader's language. */
export function labelText(parts: readonly HistoryLabel[], t: Translate, locale = 'pt-BR'): string {
  return parts.map(part => ('text' in part ? part.text : 'money' in part ? formatMoney(part.money, locale) : t(part.key, part.params ? { ...part.params } : undefined))).join(' · ');
}

export interface ChapterLanes {
  readonly lanes: Lane[];
  /** What the axis must show, before it is widened to whole units of its scale. */
  readonly span: DateRange;
}

const latest = (dates: readonly string[]) => dates.reduce((max, date) => (date > max ? date : max), dates[0] ?? '');

/** The lanes and span of one chapter, for `LaneTimeline`; `today` is the reader's date. */
export function chapterLanes(chapter: HistoryChapter, input: { t: Translate; today: string; locale?: string }): ChapterLanes {
  const { t } = input;
  const H = 'huvela.people.movements_history.lanes';
  const movements = chapter.entries.flatMap(entry => (entry.source === 'movement' ? [entry] : []));
  const lanes = chapter.lanes.map((lane): Lane => {
    const segments = lane.periods.map((period): LaneSegment => {
      const words = period.hidden ? t(`${H}.hidden`) : labelText(period.label, t, input.locale) || '—';
      const marks = [...(period.imported ? [t(`${H}.imported`)] : []), ...(period.corrected ? [t(`${H}.corrected`)] : [])];
      return {
        id: period.id,
        from: period.from,
        to: period.to,
        label: [words, ...marks].join(' · '),
        tone: period.hidden ? 'neutral' : 'primary',
        ...(period.imported ? { pattern: 'dashed' as const } : period.corrected ? { pattern: 'striped' as const } : {}),
        details: [...(period.hidden ? [t(`${H}.hidden_reason`)] : []), ...(period.imported ? [t(`${H}.imported_details`)] : [])],
        ...(period.movementId ? { href: movementPage(period.movementId) } : {}),
      };
    });
    const markers = movements.filter(entry => entry.groups.some(group => group.code === lane.code)).map((entry): LaneMarker => {
      const type = t(`huvela.people.movements_engine.types.${entry.type}`);
      const reason = entry.reasonClass ? t(`huvela.people.relationships_core.reasons.${entry.reasonClass}`) : null;
      const kind = entry.correction ? t('huvela.people.movements_engine.correction_of', { type }) : type;
      return {
        id: `${entry.id}:${lane.code}`,
        on: entry.date,
        label: reason ?? kind,
        details: [
          ...(reason ? [kind] : []),
          ...(entry.state === 'cancelled' ? [t('huvela.people.movements_engine.states.cancelled')] : []),
          ...(entry.corrected ? [t('huvela.people.movements_history.corrected')] : []),
        ],
        href: movementPage(entry.id),
      };
    });
    return { id: lane.code, label: t(lane.labelKey), segments, markers };
  });

  const lastDay = chapter.end ? addDays(chapter.end, 1) : addDays(input.today, 1);
  const ahead = [
    ...chapter.lanes.flatMap(lane => lane.periods.map(period => addDays(period.from, 1))),
    ...movements.map(entry => addDays(entry.date, 1)),
  ].filter(date => date > lastDay);
  const to = chapter.end ? lastDay : latest([lastDay, ...ahead.map(date => addDays(date, 30))]);
  const span = { from: chapter.start, to: to > chapter.start ? to : addDays(chapter.start, 1) };
  return { lanes, span };
}
