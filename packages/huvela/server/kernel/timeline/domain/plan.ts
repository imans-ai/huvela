/**
 * Classifying a write against the rows a subject's Timeline holds now (ADR 0006). Pure: the store
 * loads the current rows, asks for a plan and carries it out.
 *
 * The current rows of a subject never overlap and, from the first one on, leave no gap; the last
 * one has no end. A plan keeps that true:
 *
 * - `supersede`: rows that stop being believed. Rows are never edited, so a row whose interval
 *   must shrink or grow is superseded and `restate`d over its new interval with the same value.
 *   That keeps "as known at" exact: what was believed before the write is still there.
 * - `write`: the interval of the new row that carries the written value (none for a cancellation).
 * - `touched`: the dates whose value is now different, which is what a Period Lock must hear about.
 */
import { HuvelaError } from '../../errors';
import type { Id } from '../../ids';
import type { LocalDate } from '../../time';
import { type Interval, contains, isNonEmpty, overlaps } from './intervals';

/** A row the subject's Timeline holds now. */
export interface CurrentRow extends Interval {
  readonly id: Id;
}

/** A row restated over a new interval, with the value of `source`. */
export interface Restatement extends Interval {
  readonly source: Id;
}

export interface WritePlan {
  readonly supersede: readonly Id[];
  readonly restate: readonly Restatement[];
  readonly write: Interval | null;
  readonly touched: Interval;
}

const byStart = (rows: readonly CurrentRow[]) => [...rows].sort((a, b) => (a.from < b.from ? -1 : a.from > b.from ? 1 : 0));

/** Puts `value` over `target`: every row it overlaps is superseded and its outside parts restated. */
function cover(rows: readonly CurrentRow[], target: Interval): WritePlan {
  const supersede: Id[] = [];
  const restate: Restatement[] = [];
  for (const row of byStart(rows)) {
    if (!overlaps(row, target)) continue;
    supersede.push(row.id);
    if (row.from < target.from) restate.push({ source: row.id, from: row.from, to: target.from });
    if (target.to !== null && (row.to === null || row.to > target.to)) restate.push({ source: row.id, from: target.to, to: row.to });
  }
  return { supersede, restate, write: target, touched: target };
}

/**
 * A Change effective on `from`: the new value holds from that date until the next row that starts
 * after it (or with no end), and the row it falls in is closed at that date.
 */
export function planChange(rows: readonly CurrentRow[], from: LocalDate): WritePlan {
  const next = byStart(rows).find(row => row.from > from);
  return cover(rows, { from, to: next?.from ?? null });
}

/**
 * A Correction from `from`: replaces what was recorded on `[from, to)`. Without `to` it runs to the
 * end of the row `from` falls in, so a Correction from a row's start replaces exactly that row.
 * Nothing recorded on `from` means nothing to correct: that is a Change.
 */
export function planCorrection(rows: readonly CurrentRow[], input: { readonly from: LocalDate; readonly to?: LocalDate | null }): WritePlan {
  const at = rows.find(row => contains(row, input.from));
  if (!at) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.timeline.errors.nothing_to_correct',
      message: `Nothing is recorded on ${input.from} to correct`,
      params: { date: input.from },
    });
  }
  const target: Interval = { from: input.from, to: input.to === undefined ? at.to : input.to };
  if (!isNonEmpty(target)) {
    throw new HuvelaError('invalid_input', { message: 'A Correction covers at least one day', details: { from: target.from, to: target.to } });
  }
  return cover(rows, target);
}

/**
 * Cancels the Change that takes effect on `from`, which must not have started by `today`. The
 * row is superseded and the value before it runs on to the next row; a cancelled first row leaves
 * those dates unknown again.
 */
export function planCancellation(rows: readonly CurrentRow[], input: { readonly from: LocalDate; readonly today: LocalDate }): WritePlan {
  const sorted = byStart(rows);
  const index = sorted.findIndex(row => row.from === input.from);
  const cancelled = sorted[index];
  if (!cancelled) {
    throw new HuvelaError('not_found', {
      i18nKey: 'huvela.timeline.errors.no_change_on_date',
      message: `No Change takes effect on ${input.from}`,
      params: { date: input.from },
    });
  }
  if (cancelled.from <= input.today) {
    throw new HuvelaError('domain_rule_violated', {
      i18nKey: 'huvela.timeline.errors.not_in_future',
      message: `The Change of ${input.from} has already taken effect; correct it instead`,
      params: { date: input.from },
    });
  }
  const previous = index > 0 ? sorted[index - 1] : undefined;
  const touched: Interval = { from: cancelled.from, to: cancelled.to };
  if (!previous || previous.to !== cancelled.from) return { supersede: [cancelled.id], restate: [], write: null, touched };
  return {
    supersede: [previous.id, cancelled.id],
    restate: [{ source: previous.id, from: previous.from, to: cancelled.to }],
    write: null,
    touched,
  };
}
