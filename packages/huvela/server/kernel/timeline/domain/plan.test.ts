import { describe, expect, it } from 'vitest';
import { HuvelaError } from '../../errors';
import { type Id, deterministicId } from '../../ids';
import { LocalDate } from '../../time';
import { type Interval, contains, overlaps } from './intervals';
import { type CurrentRow, planCancellation, planChange, planCorrection } from './plan';

const d = (text: string) => LocalDate.parse(text);
const id = (key: string): Id => deterministicId('timeline-plan-test', key);
const row = (key: string, from: string, to: string | null): CurrentRow => ({ id: id(key), from: d(from), to: to === null ? null : d(to) });
const interval = (from: string, to: string | null): Interval => ({ from: d(from), to: to === null ? null : d(to) });

function expectError(act: () => unknown, code: string, i18nKey?: string) {
  try {
    act();
  }
  catch (error) {
    expect(HuvelaError.is(error, code as never), String(error)).toBe(true);
    if (i18nKey) expect((error as HuvelaError).i18nKey).toBe(i18nKey);
    return;
  }
  throw new Error(`expected ${code}`);
}

describe('half-open intervals', () => {
  it('contain their start and not their end; an open end goes on forever', () => {
    expect(contains(interval('2026-01-01', '2026-03-01'), d('2026-01-01'))).toBe(true);
    expect(contains(interval('2026-01-01', '2026-03-01'), d('2026-02-28'))).toBe(true);
    expect(contains(interval('2026-01-01', '2026-03-01'), d('2026-03-01'))).toBe(false);
    expect(contains(interval('2026-01-01', '2026-03-01'), d('2025-12-31'))).toBe(false);
    expect(contains(interval('2026-01-01', null), d('2999-12-31'))).toBe(true);
  });

  it('overlap only when they share a day; touching intervals do not', () => {
    expect(overlaps(interval('2026-01-01', '2026-03-01'), interval('2026-03-01', null))).toBe(false);
    expect(overlaps(interval('2026-01-01', '2026-03-02'), interval('2026-03-01', null))).toBe(true);
    expect(overlaps(interval('2026-01-01', null), interval('2025-01-01', '2026-01-02'))).toBe(true);
    expect(overlaps(interval('2026-01-01', null), interval('2025-01-01', '2026-01-01'))).toBe(false);
    expect(overlaps(interval('2026-01-01', null), interval('2027-01-01', null))).toBe(true);
  });
});

describe('a Change', () => {
  it('on an empty Timeline opens a row with no end', () => {
    expect(planChange([], d('2026-01-01'))).toEqual({
      supersede: [], restate: [], write: interval('2026-01-01', null), touched: interval('2026-01-01', null),
    });
  });

  it('closes the previous row at its date: the old row is restated up to the day before', () => {
    const a = row('a', '2026-01-01', null);
    expect(planChange([a], d('2026-03-01'))).toEqual({
      supersede: [a.id],
      restate: [{ source: a.id, ...interval('2026-01-01', '2026-03-01') }],
      write: interval('2026-03-01', null),
      touched: interval('2026-03-01', null),
    });
  });

  it('dated between two rows holds until the next Change, which stays', () => {
    const a = row('a', '2026-01-01', '2026-06-01');
    const b = row('b', '2026-06-01', null);
    expect(planChange([b, a], d('2026-03-01'))).toEqual({
      supersede: [a.id],
      restate: [{ source: a.id, ...interval('2026-01-01', '2026-03-01') }],
      write: interval('2026-03-01', '2026-06-01'),
      touched: interval('2026-03-01', '2026-06-01'),
    });
  });

  it('on the date of an existing row replaces that row only', () => {
    const a = row('a', '2026-01-01', '2026-06-01');
    const b = row('b', '2026-06-01', '2026-09-01');
    const c = row('c', '2026-09-01', null);
    expect(planChange([a, b, c], d('2026-06-01'))).toEqual({
      supersede: [b.id], restate: [], write: interval('2026-06-01', '2026-09-01'), touched: interval('2026-06-01', '2026-09-01'),
    });
  });

  it('before the first row fills the time up to it (history loaded after an Opening State)', () => {
    const a = row('a', '2026-01-01', null);
    expect(planChange([a], d('2024-05-01'))).toEqual({
      supersede: [], restate: [], write: interval('2024-05-01', '2026-01-01'), touched: interval('2024-05-01', '2026-01-01'),
    });
  });
});

describe('a Correction', () => {
  const a = row('a', '2026-01-01', '2026-06-01');
  const b = row('b', '2026-06-01', null);

  it('from a row\'s start replaces that row for the same interval', () => {
    expect(planCorrection([a, b], { from: d('2026-01-01') })).toEqual({
      supersede: [a.id], restate: [], write: interval('2026-01-01', '2026-06-01'), touched: interval('2026-01-01', '2026-06-01'),
    });
    expect(planCorrection([a, b], { from: d('2026-06-01') })).toEqual({
      supersede: [b.id], restate: [], write: interval('2026-06-01', null), touched: interval('2026-06-01', null),
    });
  });

  it('from inside a row corrects the rest of it and restates its beginning', () => {
    expect(planCorrection([a, b], { from: d('2026-02-15') })).toEqual({
      supersede: [a.id],
      restate: [{ source: a.id, ...interval('2026-01-01', '2026-02-15') }],
      write: interval('2026-02-15', '2026-06-01'),
      touched: interval('2026-02-15', '2026-06-01'),
    });
  });

  it('over an interval across rows restates what lies outside it (a wrong effective date)', () => {
    expect(planCorrection([a, b], { from: d('2026-05-01'), to: d('2026-07-01') })).toEqual({
      supersede: [a.id, b.id],
      restate: [
        { source: a.id, ...interval('2026-01-01', '2026-05-01') },
        { source: b.id, ...interval('2026-07-01', null) },
      ],
      write: interval('2026-05-01', '2026-07-01'),
      touched: interval('2026-05-01', '2026-07-01'),
    });
  });

  it('is refused where nothing was recorded: before the first row, or on an empty Timeline', () => {
    expectError(() => planCorrection([a, b], { from: d('2025-12-31') }), 'domain_rule_violated', 'huvela.timeline.errors.nothing_to_correct');
    expectError(() => planCorrection([], { from: d('2026-01-01') }), 'domain_rule_violated', 'huvela.timeline.errors.nothing_to_correct');
  });

  it('is refused over an empty interval', () => {
    expectError(() => planCorrection([a, b], { from: d('2026-03-01'), to: d('2026-03-01') }), 'invalid_input');
  });
});

describe('cancelling a future Change', () => {
  const today = d('2026-11-14');

  it('removes the row and lets the previous value run on to the next row', () => {
    const a = row('a', '2026-01-01', '2027-01-01');
    const b = row('b', '2027-01-01', '2027-06-01');
    const c = row('c', '2027-06-01', null);
    expect(planCancellation([a, b, c], { from: d('2027-01-01'), today })).toEqual({
      supersede: [a.id, b.id],
      restate: [{ source: a.id, ...interval('2026-01-01', '2027-06-01') }],
      write: null,
      touched: interval('2027-01-01', '2027-06-01'),
    });
  });

  it('of the last row reopens the previous row', () => {
    const a = row('a', '2026-01-01', '2027-01-01');
    const b = row('b', '2027-01-01', null);
    expect(planCancellation([a, b], { from: d('2027-01-01'), today })).toEqual({
      supersede: [a.id, b.id], restate: [{ source: a.id, ...interval('2026-01-01', null) }], write: null, touched: interval('2027-01-01', null),
    });
  });

  it('of the first row leaves the time before the next row unknown again', () => {
    const b = row('b', '2027-01-01', null);
    expect(planCancellation([b], { from: d('2027-01-01'), today })).toEqual({
      supersede: [b.id], restate: [], write: null, touched: interval('2027-01-01', null),
    });
  });

  it('is refused for a row that has started, and when no row starts on the date', () => {
    const a = row('a', '2026-01-01', '2026-11-14');
    const b = row('b', '2026-11-14', null);
    expectError(() => planCancellation([a, b], { from: d('2026-11-14'), today }), 'domain_rule_violated', 'huvela.timeline.errors.not_in_future');
    expectError(() => planCancellation([a, b], { from: d('2027-02-01'), today }), 'not_found', 'huvela.timeline.errors.no_change_on_date');
  });
});
