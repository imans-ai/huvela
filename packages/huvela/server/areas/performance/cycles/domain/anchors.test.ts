/**
 * Anchored dates of Review Programmes: offsets, month ends, 29 February, the anchor month, and a
 * moved trial end (a pending review follows it, a started one is flagged).
 */
import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import type { StageOffsets } from '../../templates/domain/programme';
import { offsetsProblem } from '../../templates/domain/programme';
import { admissionAnchorDate, anchorMonth, anniversariesAround, monthBounds, reconcile, stageDates, stillOpen, trialOccurrence } from './anchors';

const day = (text: string) => LocalDate.parse(text);

/** The Brazil pack's early-tenure offsets: everything done ten days before the trial term ends. */
const EARLY: StageOffsets = { opens: -24, answeringDue: -12, answeringCutoff: -10, conclusionDue: -10, releaseFrom: -12, releaseUntil: -10 };

describe('anchor dates', () => {
  it('adds months then days to the admission date, a missing day becoming the month end', () => {
    expect(admissionAnchorDate(day('2026-01-15'), { months: 0, days: 90 })).toBe('2026-04-15');
    expect(admissionAnchorDate(day('2025-08-31'), { months: 6, days: 0 })).toBe('2026-02-28');
    expect(admissionAnchorDate(day('2027-08-31'), { months: 6, days: 0 })).toBe('2028-02-29');
    expect(admissionAnchorDate(day('2026-01-31'), { months: 1, days: 1 })).toBe('2026-03-01');
  });

  it('gives the last anniversary and the next one, 29 February becoming 28 February in a common year', () => {
    expect(anniversariesAround(day('2024-02-29'), day('2026-11-14'))).toEqual([
      { key: 'anniversary-2', date: '2026-02-28' },
      { key: 'anniversary-3', date: '2027-02-28' },
    ]);
    expect(anniversariesAround(day('2024-02-29'), day('2027-12-01'))[1]).toEqual({ key: 'anniversary-4', date: '2028-02-29' });
    expect(anniversariesAround(day('2026-06-01'), day('2026-11-14'))).toEqual([{ key: 'anniversary-1', date: '2027-06-01' }]);
    expect(anniversariesAround(day('2026-12-01'), day('2026-11-14'))).toEqual([{ key: 'anniversary-1', date: '2027-12-01' }]);
    expect(anniversariesAround(day('2020-11-14'), day('2026-11-14'))).toEqual([
      { key: 'anniversary-6', date: '2026-11-14' },
      { key: 'anniversary-7', date: '2027-11-14' },
    ]);
  });

  it('keys a trial occurrence by its term', () => {
    expect(trialOccurrence({ end: day('2026-11-30'), sequence: 1 })).toEqual({ key: 'trial-1', date: '2026-11-30' });
    expect(trialOccurrence({ end: day('2026-12-16'), sequence: 2 })).toEqual({ key: 'trial-2', date: '2026-12-16', extends: 'trial-1' });
  });
});

describe('stage dates', () => {
  it('applies the offsets to the anchor date, across a month end', () => {
    expect(stageDates(day('2026-03-05'), EARLY)).toEqual({
      opensOn: '2026-02-09',
      schedule: { answeringDue: '2026-02-21', answeringCutoff: '2026-02-23', conclusionDue: '2026-02-23', releaseFrom: '2026-02-21', releaseUntil: '2026-02-23' },
    });
    expect(stageDates(day('2028-03-10'), EARLY).schedule.answeringDue).toBe('2028-02-27');
  });

  it('groups by the anchor date\'s month, whatever the stage dates', () => {
    expect(anchorMonth(day('2026-03-05'))).toBe('2026-03');
    expect(monthBounds('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthBounds('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
  });

  it('keeps an occurrence open until its release window closes', () => {
    expect(stillOpen({ key: 'trial-1', date: day('2026-11-24') }, EARLY, day('2026-11-14'))).toBe(true);
    expect(stillOpen({ key: 'trial-1', date: day('2026-11-23') }, EARLY, day('2026-11-14'))).toBe(false);
  });

  it('refuses offsets out of order', () => {
    expect(offsetsProblem(EARLY)).toBeNull();
    expect(offsetsProblem({ ...EARLY, opens: -11 })).toEqual({ problem: 'opens_after_due', field: 'opens' });
    expect(offsetsProblem({ ...EARLY, answeringCutoff: -13 })).toEqual({ problem: 'cutoff_before_due', field: 'answeringCutoff' });
    expect(offsetsProblem({ ...EARLY, conclusionDue: -13 })).toEqual({ problem: 'conclusion_before_answering', field: 'conclusionDue' });
    expect(offsetsProblem({ ...EARLY, releaseFrom: -9 })).toEqual({ problem: 'release_window_reversed', field: 'releaseUntil' });
  });
});

describe('reconciling enrolled occurrences', () => {
  const today = day('2026-11-14');
  const term1 = { key: 'trial-1', date: day('2026-12-01') };
  const term2 = trialOccurrence({ end: day('2027-01-15'), sequence: 2 });

  it('enrols an occurrence not enrolled yet, unless its window has closed or the rule refuses it', () => {
    expect(reconcile({ enrolled: [], current: [term1], followsMoves: true, offsets: EARLY, today }).enrol).toEqual([term1]);
    expect(reconcile({ enrolled: [], current: [{ key: 'trial-1', date: day('2026-11-20') }], followsMoves: true, offsets: EARLY, today }).enrol).toEqual([]);
    expect(reconcile({ enrolled: [], current: [term1], followsMoves: true, offsets: EARLY, today, canEnrol: () => false }).enrol).toEqual([]);
  });

  it('never enrols one occurrence twice, whatever became of its review', () => {
    for (const status of ['pending', 'started', 'done'] as const) {
      expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status }], current: [term1], followsMoves: true, offsets: EARLY, today }))
        .toEqual({ enrol: [], redate: [], flag: [] });
    }
  });

  it('moves a pending review to an extended trial term, and enrols nothing more', () => {
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'pending' }], current: [term2], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [{ reviewId: 'r1', occurrence: term2 }], flag: [] });
  });

  it('flags a started review when the trial term is extended, and enrols the new term on its own', () => {
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'started' }], current: [term2], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [term2], redate: [], flag: ['r1'] });
  });

  it('holds one review for the trial\'s new end when the extension is known before the first term ends', () => {
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'pending' }], current: [term1, term2], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [{ reviewId: 'r1', occurrence: term2 }], flag: [] });
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'started' }], current: [term1, term2], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [term2], redate: [], flag: ['r1'] });
    expect(reconcile({ enrolled: [], current: [term1, term2], followsMoves: true, offsets: EARLY, today }).enrol).toEqual([term2]);
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term2, status: 'pending' }], current: [term2], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [], flag: [] });
  });

  it('does not read a term that went by as a move', () => {
    const past = { key: 'trial-1', date: day('2026-11-01') };
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...past, status: 'started' }], current: [], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [], flag: [] });
  });

  it('lets a pending review follow when its occurrence vanished before its date', () => {
    const replaced = { key: 'trial-9', date: day('2026-12-20') };
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'pending' }], current: [replaced], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [{ reviewId: 'r1', occurrence: replaced }], flag: [] });
  });

  it('re-dates a pending review when its own date is corrected, and flags a started one', () => {
    const corrected = { key: 'trial-1', date: day('2026-12-05') };
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'pending' }], current: [corrected], followsMoves: true, offsets: EARLY, today }).redate)
      .toEqual([{ reviewId: 'r1', occurrence: corrected }]);
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'started' }], current: [corrected], followsMoves: true, offsets: EARLY, today }).flag).toEqual(['r1']);
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...term1, status: 'done' }], current: [corrected], followsMoves: true, offsets: EARLY, today }))
      .toEqual({ enrol: [], redate: [], flag: [] });
  });

  it('leaves the reviews of a past anniversary alone when the anchor does not follow moves', () => {
    const past = { key: 'anniversary-1', date: day('2025-12-01') };
    const next = { key: 'anniversary-2', date: day('2026-12-01') };
    const offsets: StageOffsets = { opens: -30, answeringDue: -10, answeringCutoff: -5, conclusionDue: 0, releaseFrom: 0, releaseUntil: 14 };
    expect(reconcile({ enrolled: [{ reviewId: 'r1', ...past, status: 'started' }], current: [next], followsMoves: false, offsets, today }))
      .toEqual({ enrol: [next], redate: [], flag: [] });
  });
});
