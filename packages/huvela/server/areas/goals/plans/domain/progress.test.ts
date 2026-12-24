import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../../../kernel/time';
import { type ProgressLine, type ProgressReading, goalProgress, lineProgress, slotStart } from './progress';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-16');

function line(values: Partial<ProgressLine> & Pick<ProgressLine, 'kind'>): ProgressLine {
  return {
    id: 'kr-1',
    direction: null,
    startValue: null,
    targetValue: null,
    bound: null,
    lowerValue: null,
    upperValue: null,
    observationCadence: null,
    milestones: [],
    weight: '1',
    pace: true,
    state: 'active',
    startsOn: day('2026-10-01'),
    dueOn: day('2026-12-31'),
    ...values,
  };
}

const reading = (asOf: string, values: Omit<ProgressReading, 'asOf'>): ProgressReading => ({ asOf: day(asOf), ...values });

describe('the progress of an update-sourced Key Result', () => {
  it('is not measured without a Reading, and never zero', () => {
    for (const kind of ['number', 'milestone', 'binary'] as const) {
      const measured = lineProgress(line({ kind, direction: kind === 'number' ? 'increase' : null, startValue: '0', targetValue: '10' }), [], TODAY);
      expect(measured).toMatchObject({ attainment: null, progress: null, coverage: 0, pace: null });
    }
  });

  it('reads an increase from its start value, signed and uncapped, with progress capped', () => {
    const revenue = line({ kind: 'currency', direction: 'increase', startValue: '100', targetValue: '200' });
    expect(lineProgress(revenue, [reading('2026-10-20', { value: '150' })], TODAY)).toMatchObject({ attainment: 0.5, progress: 0.5, coverage: 1, current: '150' });
    expect(lineProgress(revenue, [reading('2026-10-20', { value: '250' })], TODAY)).toMatchObject({ attainment: 1.5, progress: 1 });
    // The latest Reading stands, whatever order they were given in.
    expect(lineProgress(revenue, [reading('2026-11-10', { value: '120' }), reading('2026-10-20', { value: '180' })], TODAY).attainment).toBeCloseTo(0.2);
  });

  it('reads a decrease from above, and keeps a negative attainment while progress floors at zero', () => {
    const scrap = line({ kind: 'percentage', direction: 'decrease', startValue: '8', targetValue: '4' });
    expect(lineProgress(scrap, [reading('2026-11-01', { value: '6' })], TODAY)).toMatchObject({ attainment: 0.5, progress: 0.5 });
    const worse = lineProgress(scrap, [reading('2026-11-01', { value: '9' })], TODAY);
    expect(worse.attainment).toBeCloseTo(-0.25);
    expect(worse.progress).toBe(0);
  });

  it('counts milestones by weight and a binary line as 0 or 1', () => {
    const plan = line({
      kind: 'milestone',
      milestones: [
        { id: 'm1', title: 'Desenho', dueOn: null, weight: '1' },
        { id: 'm2', title: 'Piloto', dueOn: null, weight: '3' },
      ],
    });
    expect(lineProgress(plan, [reading('2026-11-01', { milestonesDone: ['m2'] })], TODAY).attainment).toBe(0.75);
    expect(lineProgress(plan, [reading('2026-11-01', { milestonesDone: [] })], TODAY)).toMatchObject({ attainment: 0, coverage: 1 });
    const binary = line({ kind: 'binary' });
    expect(lineProgress(binary, [reading('2026-11-01', { done: false }), reading('2026-11-02', { done: true })], TODAY).attainment).toBe(1);
  });

  it('judges a maintain line by its compliant slots, an empty slot being unknown and lowering coverage', () => {
    const inspections = line({
      kind: 'percentage',
      direction: 'maintain',
      bound: 'at_least',
      lowerValue: '95',
      observationCadence: 'weekly',
      startsOn: day('2026-10-05'),
    });
    // Weekly slots from Monday 5 Oct to the week of 16 Nov: six ended weeks, then the current one.
    const readings = [
      reading('2026-10-06', { value: '97' }),
      reading('2026-10-13', { value: '90' }),
      reading('2026-10-15', { value: '96' }),
      reading('2026-10-20', { value: '99' }),
      reading('2026-11-03', { value: '94' }),
      reading('2026-11-10', { value: '98' }),
    ];
    const measured = lineProgress(inspections, readings, TODAY);
    // Observed: weeks of 5, 12 (the last Reading, 96, stands), 19 Oct, 2 and 9 Nov; 26 Oct is unknown.
    expect(measured.attainment).toBeCloseTo(4 / 5);
    expect(measured.coverage).toBeCloseTo(5 / 6);
    expect(measured.pace).toBeNull();
  });

  it('starts weekly slots on Monday and monthly slots on the 1st', () => {
    expect(slotStart('weekly', day('2026-11-15'))).toBe('2026-11-09');
    expect(slotStart('weekly', day('2026-11-16'))).toBe('2026-11-16');
    expect(slotStart('monthly', day('2026-11-16'))).toBe('2026-11-01');
  });

  it('hints the pace against the straight line, unless switched off', () => {
    const sales = line({ kind: 'number', direction: 'increase', startValue: '0', targetValue: '100', startsOn: day('2026-10-01'), dueOn: day('2026-12-30') });
    // Half of the 90 days have passed on 15 Nov.
    expect(lineProgress(sales, [reading('2026-11-10', { value: '70' })], day('2026-11-15')).pace).toBe('ahead');
    expect(lineProgress(sales, [reading('2026-11-10', { value: '50' })], day('2026-11-15')).pace).toBe('on_pace');
    expect(lineProgress(sales, [reading('2026-11-10', { value: '20' })], day('2026-11-15')).pace).toBe('behind');
    expect(lineProgress({ ...sales, pace: false }, [reading('2026-11-10', { value: '20' })], day('2026-11-15')).pace).toBeNull();
  });
});

describe('the progress of a goal', () => {
  const lines = [
    line({ id: 'a', kind: 'number', direction: 'increase', startValue: '0', targetValue: '10', weight: '2' }),
    line({ id: 'b', kind: 'binary', weight: '1' }),
    line({ id: 'c', kind: 'binary', weight: '1', state: 'dropped' }),
  ];

  it('is the weighted average of its active measured lines, with the measured weight as coverage', () => {
    const readings: Record<string, ProgressReading[]> = { a: [reading('2026-11-01', { value: '5' })], c: [reading('2026-11-01', { done: true })] };
    const measured = goalProgress(lines, id => readings[id] ?? [], TODAY);
    expect(measured.value).toBeCloseTo(0.5);
    expect(measured.coverage).toBeCloseTo(2 / 3);
    const both = goalProgress(lines, id => (id === 'b' ? [reading('2026-11-01', { done: true })] : readings[id] ?? []), TODAY);
    expect(both.value).toBeCloseTo((2 * 0.5 + 1) / 3);
    expect(both.coverage).toBe(1);
  });

  it('is not measured with nothing measured or no line at all', () => {
    expect(goalProgress(lines, () => [], TODAY)).toMatchObject({ value: null, coverage: 0 });
    expect(goalProgress([], () => [], TODAY)).toEqual({ value: null, coverage: 0, lines: [] });
  });
});
