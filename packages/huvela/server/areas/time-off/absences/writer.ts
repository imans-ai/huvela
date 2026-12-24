/**
 * The Absence Timeline writer (ADR 0030): after a command has written its segments, it makes the
 * Timeline say, over the interval the command touched, what the believed segments say. Hidden here:
 * the first `present` row from the relationship's start, the boundaries a Change must cover so that
 * no older row survives inside the interval, the trailing Change that gives back the dates after it,
 * the revision of a partly-away date, and Corrections over exact intervals for a wrong record.
 *
 * Writes are Changes (reality changed: recorded, extended, shortened, interrupted) or Corrections
 * (it was recorded wrongly). Either way the Timeline kernel records the Period Impacts in the closed
 * periods of every owner that pinned the relationship.
 */
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import type { LocalDate } from '../../../kernel/time';
import type { TimelineEntry } from '../../../kernel/timeline';
import { type DateInterval, type ProjectedValue, projectRuns, valueOn } from './domain/segments';
import { liveSegmentsOf } from './rows';
import type { AbsenceStateValue } from './schema';
import { absenceTimeline } from './timelines';

interface StoredValue {
  readonly state: AbsenceStateValue;
  readonly absenceId: Id | null;
  readonly segmentId: Id | null;
  readonly partialRevision: number | null;
}

export interface ProjectionInput {
  readonly relationshipId: Id;
  /** The dates the command changed, `to` excluded; `null` runs on with no end. */
  readonly interval: DateInterval;
  /** `change` when reality changed; `correction` when the earlier record was wrong. */
  readonly mode: 'change' | 'correction';
  /** Required for a correction; kept on every row written. */
  readonly reason?: string | null;
  /** The relationship's first day: before the first absence, the Timeline says "present" from it. */
  readonly relationshipStart: LocalDate;
}

const sameStored = (row: StoredValue, value: ProjectedValue) => {
  if (value.state === 'partly_away' || row.state !== value.state) return false;
  if (value.state === 'present') return true;
  return row.absenceId === value.absenceId && row.segmentId === value.segmentId;
};

/** Writes the Absence Timeline of one relationship over an interval from the segments believed now. */
export async function writeProjection(ctx: CommandContext, input: ProjectionInput): Promise<void> {
  const subjectId = input.relationshipId;
  const segments = await liveSegmentsOf(ctx, [subjectId]);
  const history = await absenceTimeline.history(ctx, { subjectId });
  const rows: readonly TimelineEntry<StoredValue>[] = history.rows as unknown as readonly TimelineEntry<StoredValue>[];
  const reason = input.reason?.trim() || undefined;

  if (rows.length === 0 && input.relationshipStart < input.interval.from) {
    await absenceTimeline.change(ctx, { subjectId, from: input.relationshipStart, value: { state: 'present', absenceId: null, segmentId: null, partialRevision: null } });
  }

  const stored = async (value: ProjectedValue, date: LocalDate): Promise<StoredValue> => {
    if (value.state === 'present') return { state: 'present', absenceId: null, segmentId: null, partialRevision: null };
    if (value.state === 'away') return { state: 'away', absenceId: value.absenceId, segmentId: value.segmentId, partialRevision: null };
    const before = await absenceTimeline.at(ctx, { subjectId, date });
    const previous = before.state === 'known' ? (before.value as unknown as StoredValue).partialRevision ?? 0 : 0;
    return { state: 'partly_away', absenceId: value.absenceId, segmentId: value.segmentId, partialRevision: previous + 1 };
  };

  const runs = projectRuns(segments, input.interval);

  if (input.mode === 'correction') {
    for (const run of runs) {
      const value = await stored(run.value, run.from);
      const recorded = rows.some(row => row.from <= run.from && (row.to === null || run.from < row.to));
      if (recorded) await absenceTimeline.correct(ctx, { subjectId, from: run.from, to: run.to, value, reason: reason ?? 'correction' });
      else await absenceTimeline.change(ctx, { subjectId, from: run.from, value, ...(reason ? { reason } : {}) });
    }
    return;
  }

  // A Change holds until the next row that starts after it: every row that starts inside the
  // interval is a boundary too, so that none survives with an old value.
  const inside = (date: LocalDate) => date >= input.interval.from && (input.interval.to === null || date < input.interval.to);
  const boundaries = new Set<LocalDate>(runs.map(run => run.from));
  for (const row of rows) if (inside(row.from)) boundaries.add(row.from);
  for (const date of [...boundaries].sort()) {
    const value = valueOn(segments, date);
    const existing = rows.find(row => row.from === date);
    if (existing && sameStored(existing.value, value)) continue;
    await absenceTimeline.change(ctx, { subjectId, from: date, value: await stored(value, date), ...(reason ? { reason } : {}) });
  }
  const after = input.interval.to;
  if (after !== null && !rows.some(row => row.from === after)) {
    await absenceTimeline.change(ctx, { subjectId, from: after, value: await stored(valueOn(segments, after), after), ...(reason ? { reason } : {}) });
  }
}
