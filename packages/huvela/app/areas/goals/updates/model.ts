/**
 * The pure part of the Goal Update screens: what the update routes under `/api/huvela/ui/goals`
 * answer (client code never imports server types, ADR 0010), the Readings of a line as a series
 * for its sparkline and table, the effect a new Reading would have before it is saved, the update
 * form's state with the body it sends, and where a refusal lands on it. No Nuxt or Vue runtime
 * import.
 *
 * Nothing here ranks, scores or turns an unmeasured line into a number.
 */
import type { GoalCard, GoalStatus, KeyResultView } from '../plans/model';
import type { CycleView } from '../cycles/model';

export type DeclaredStatus = 'on_track' | 'at_risk' | 'off_track';
export const DECLARED_STATUSES: readonly DeclaredStatus[] = ['on_track', 'at_risk', 'off_track'];

export interface PersonName {
  readonly personId: string;
  readonly name: string | null;
}

export interface ReadingView {
  readonly keyResultId: string;
  readonly value: string | null;
  readonly milestonesDone: readonly string[] | null;
  readonly done: boolean | null;
}

export interface UpdateView {
  readonly id: string;
  readonly asOf: string;
  readonly recordedAt: string;
  readonly author: PersonName | null;
  readonly onBehalfOf: PersonName | null;
  readonly status: DeclaredStatus | null;
  readonly note: { readonly progress: string | null; readonly obstacles: string | null; readonly nextSteps: string | null } | null;
  readonly readings: readonly ReadingView[] | null;
  readonly evidence: readonly { readonly url: string; readonly label: string | null }[] | null;
  readonly supersedesId: string | null;
  readonly supersededById: string | null;
  readonly reason: string | null;
  readonly canCorrect: boolean;
}

export interface HandoverNoteView {
  readonly id: string;
  readonly author: PersonName;
  readonly text: string;
  readonly recordedAt: string;
}

/** `GET /api/huvela/ui/goals/goals/[goalId]/updates`. */
export interface GoalUpdatesView {
  readonly goalId: string;
  readonly view: 'full' | 'colleague';
  readonly status: GoalStatus | null;
  readonly lastUpdateOn: string | null;
  readonly stale: boolean;
  readonly owed: boolean;
  readonly slot: { readonly start: string; readonly end: string } | null;
  readonly updates: readonly UpdateView[];
  readonly handoverNotes: readonly HandoverNoteView[];
  readonly can: {
    readonly post: boolean;
    readonly declareStatus: boolean;
    readonly note: boolean;
    readonly onBehalf: boolean;
    readonly keyResultIds: readonly string[];
  };
}

export type TeamFlag = 'manager_changed' | 'stale' | 'at_risk' | 'no_plan' | 'not_reported';

export interface TeamRow {
  readonly relationshipId: string;
  readonly personId: string;
  readonly name: string | null;
  readonly flags: readonly TeamFlag[];
  readonly goals: readonly GoalCard[];
  readonly counts: { readonly active: number; readonly drafts: number; readonly stale: number; readonly atRisk: number; readonly notReported: number };
  readonly lastUpdateOn: string | null;
}

/** `GET /api/huvela/ui/goals/team`. */
export interface TeamGoals {
  readonly rows: readonly TeamRow[];
  readonly accountable: readonly GoalCard[];
  readonly cycles: readonly CycleView[];
}

export type AttentionKind = 'update_due' | 'stale' | 'handover_note' | 'review_after_change' | 'accountable_vacant' | 'unit_closed' | 'reporter_gone';

/** One row of `GET /api/huvela/ui/goals/attention`. */
export interface AttentionRow {
  readonly kind: AttentionKind;
  readonly goalId: string;
  readonly title: string;
  readonly ownerLabel: string | null;
  readonly until: string | null;
  /** For an update owed: whether the viewer answers as the owner (or Accountable) or as a Reporter. */
  readonly as: 'owner' | 'reporter' | null;
}

export interface MineCardData {
  readonly updatesDue: number;
  readonly stale: number;
}

export interface TeamCardData {
  readonly stale: number;
  readonly atRisk: number;
  readonly toReview: number;
}

// ---------------------------------------------------------------------------------------------
// The Readings of a line

/** The updates that still count: every one no correction superseded. */
export const standing = (updates: readonly UpdateView[]): UpdateView[] => updates.filter(update => update.supersededById === null);

/** Whether a line takes a value (and so draws a series). */
export const isNumeric = (line: Pick<KeyResultView, 'kind'>): boolean => line.kind === 'number' || line.kind === 'percentage' || line.kind === 'currency';

export interface SeriesPoint {
  readonly asOf: string;
  readonly value: number | null;
  /** The value the form would add, not saved yet. */
  readonly preview: number | null;
}

/**
 * The standing Readings of a numeric line, oldest first, one point per day (the latest of the day
 * stands), and the draft value as a separate preview point on `draftOn`.
 */
export function seriesOf(updates: readonly UpdateView[], lineId: string, draft: { readonly value: string; readonly on: string } | null = null): SeriesPoint[] {
  const byDay = new Map<string, number>();
  const ordered = [...standing(updates)].sort((a, b) => (a.asOf < b.asOf ? -1 : a.asOf > b.asOf ? 1 : a.recordedAt < b.recordedAt ? -1 : 1));
  for (const update of ordered) {
    const reading = update.readings?.find(item => item.keyResultId === lineId);
    const value = reading?.value === null || reading?.value === undefined ? Number.NaN : Number(reading.value);
    if (Number.isFinite(value)) byDay.set(update.asOf, value);
  }
  const points: SeriesPoint[] = [...byDay.entries()].map(([asOf, value]) => ({ asOf, value, preview: null }));
  const draftValue = draft && draft.value.trim() !== '' ? Number(draft.value) : Number.NaN;
  if (draft && Number.isFinite(draftValue)) {
    const last = points.at(-1);
    // The preview line starts at the last saved value, so the step it would add is visible.
    if (last && last.asOf !== draft.on) points[points.length - 1] = { ...last, preview: last.value };
    const same = points.findIndex(point => point.asOf === draft.on);
    if (same >= 0) points[same] = { ...points[same]!, preview: draftValue };
    else points.push({ asOf: draft.on, value: null, preview: draftValue });
  }
  return points;
}

/**
 * What a new value would make of a line, before it is saved: the progress (floored at 0, capped at
 * 1) for an `increase` or `decrease` line, whether it complies for a `maintain` line; `null` when
 * the value is not a number or the line has no start and target.
 */
export function previewOf(line: Pick<KeyResultView, 'kind' | 'direction' | 'startValue' | 'targetValue' | 'bound' | 'lowerValue' | 'upperValue'>, value: string): { readonly progress: number | null; readonly complies: boolean | null } | null {
  if (!isNumeric(line) || value.trim() === '') return null;
  const current = Number(value);
  if (!Number.isFinite(current)) return null;
  if (line.direction === 'maintain') {
    const lower = line.lowerValue === null ? null : Number(line.lowerValue);
    const upper = line.upperValue === null ? null : Number(line.upperValue);
    if (line.bound === 'at_least') return { progress: null, complies: lower !== null && current >= lower };
    if (line.bound === 'at_most') return { progress: null, complies: upper !== null && current <= upper };
    if (line.bound === 'within') return { progress: null, complies: lower !== null && upper !== null && current >= lower && current <= upper };
    return null;
  }
  const start = line.startValue === null ? Number.NaN : Number(line.startValue);
  const target = line.targetValue === null ? Number.NaN : Number(line.targetValue);
  if (!Number.isFinite(start) || !Number.isFinite(target) || start === target) return null;
  return { progress: Math.min(1, Math.max(0, (current - start) / (target - start))), complies: null };
}

// ---------------------------------------------------------------------------------------------
// The update form

export type BinaryAnswer = 'unanswered' | 'yes' | 'no';

export interface UpdateFormState {
  asOf: string;
  /** `none`: no status declared in this update. */
  status: DeclaredStatus | 'none';
  progress: string;
  obstacles: string;
  nextSteps: string;
  values: Record<string, string>;
  milestones: Record<string, string[]>;
  /** `unanswered`: no Reading of the binary line. */
  done: Record<string, BinaryAnswer>;
  link: string;
  linkLabel: string;
}

export interface UpdateBody {
  readonly asOf: string;
  readonly status: DeclaredStatus | null;
  readonly note: { readonly progress: string | null; readonly obstacles: string | null; readonly nextSteps: string | null } | null;
  readonly readings: readonly { readonly keyResultId: string; readonly value?: string; readonly milestonesDone?: readonly string[]; readonly done?: boolean }[];
  readonly evidence: readonly { readonly url: string; readonly label: string | null }[];
}

const nullIfEmpty = (text: string): string | null => (text.trim() === '' ? null : text.trim());

/** The form for a new update: today's date, no status, each milestone line with what was done last. */
export function emptyUpdate(today: string, lines: readonly KeyResultView[], updates: readonly UpdateView[]): UpdateFormState {
  const latest = (lineId: string) => standing(updates).find(update => update.readings?.some(item => item.keyResultId === lineId))?.readings?.find(item => item.keyResultId === lineId) ?? null;
  return {
    asOf: today,
    status: 'none',
    progress: '',
    obstacles: '',
    nextSteps: '',
    values: Object.fromEntries(lines.filter(isNumeric).map(line => [line.id, ''])),
    milestones: Object.fromEntries(lines.filter(line => line.kind === 'milestone').map(line => [line.id, [...(latest(line.id)?.milestonesDone ?? [])]])),
    done: Object.fromEntries(lines.filter(line => line.kind === 'binary').map(line => [line.id, 'unanswered' as BinaryAnswer])),
    link: '',
    linkLabel: '',
  };
}

/** The form opened on an update to correct it: everything it said. */
export function updateToForm(update: UpdateView, lines: readonly KeyResultView[]): UpdateFormState {
  const readingOf = (lineId: string) => update.readings?.find(item => item.keyResultId === lineId) ?? null;
  const [link] = update.evidence ?? [];
  return {
    asOf: update.asOf,
    status: update.status ?? 'none',
    progress: update.note?.progress ?? '',
    obstacles: update.note?.obstacles ?? '',
    nextSteps: update.note?.nextSteps ?? '',
    values: Object.fromEntries(lines.filter(isNumeric).map(line => [line.id, readingOf(line.id)?.value ?? ''])),
    milestones: Object.fromEntries(lines.filter(line => line.kind === 'milestone').map(line => [line.id, [...(readingOf(line.id)?.milestonesDone ?? [])]])),
    done: Object.fromEntries(lines.filter(line => line.kind === 'binary').map((line) => {
      const done = readingOf(line.id)?.done;
      const answer: BinaryAnswer = done === true ? 'yes' : done === false ? 'no' : 'unanswered';
      return [line.id, answer];
    })),
    link: link?.url ?? '',
    linkLabel: link?.label ?? '',
  };
}

/**
 * The body the form sends. A milestone line is sent only when its ticks changed from what was last
 * read (`untouched` holds those), so opening the form never records a Reading by itself; a value
 * left empty and a binary line left unanswered record nothing.
 */
export function updateBody(state: UpdateFormState, options: { readonly lines: readonly KeyResultView[]; readonly untouched: Readonly<Record<string, readonly string[]>>; readonly withNote: boolean }): UpdateBody {
  const readings: UpdateBody['readings'][number][] = [];
  for (const line of options.lines) {
    if (isNumeric(line)) {
      const value = state.values[line.id]?.trim() ?? '';
      if (value !== '') readings.push({ keyResultId: line.id, value });
    }
    else if (line.kind === 'milestone') {
      const done = state.milestones[line.id] ?? [];
      const before = options.untouched[line.id] ?? [];
      const same = done.length === before.length && done.every(id => before.includes(id));
      if (!same) readings.push({ keyResultId: line.id, milestonesDone: [...done] });
    }
    else if (line.kind === 'binary') {
      const answer = state.done[line.id] ?? 'unanswered';
      if (answer !== 'unanswered') readings.push({ keyResultId: line.id, done: answer === 'yes' });
    }
  }
  const note = options.withNote ? { progress: nullIfEmpty(state.progress), obstacles: nullIfEmpty(state.obstacles), nextSteps: nullIfEmpty(state.nextSteps) } : null;
  const link = state.link.trim();
  return {
    asOf: state.asOf,
    status: state.status === 'none' ? null : state.status,
    note,
    readings,
    evidence: options.withNote && link !== '' ? [{ url: link, label: nullIfEmpty(state.linkLabel) }] : [],
  };
}

/** The form field a refused input path names (`readings.0.value` → the line's field), or `null` for the strip. */
export function updateFieldOf(path: string, body: Pick<UpdateBody, 'readings'>): string | null {
  const [head, index, part] = path.split('.');
  if (head === 'asOf' || head === 'status') return head;
  if (head === 'note' && (index === 'progress' || index === 'obstacles' || index === 'nextSteps')) return index;
  if (head === 'evidence') return part === 'label' ? 'linkLabel' : 'link';
  if (head === 'readings' && index !== undefined) {
    const reading = body.readings[Number(index)];
    if (!reading) return null;
    if (part === 'milestonesDone') return `milestones.${reading.keyResultId}`;
    if (part === 'done') return `done.${reading.keyResultId}`;
    return `values.${reading.keyResultId}`;
  }
  return null;
}
