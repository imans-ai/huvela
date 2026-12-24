import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../time';
import { DEFAULT_STAGES, actorStage, stageAllows, stageList } from './stage';

const day = (text: string) => LocalDate.parse(text);
const TODAY = day('2026-11-14');
const span = (start: string, end: string | null = null) => ({ start: day(start), end: end === null ? null : day(end) });

describe('actorStage', () => {
  const cases = [
    { name: 'no relationship at all', inForce: 0, history: [], stage: 'pre_hire' },
    { name: 'a relationship that starts later', inForce: 0, history: [span('2026-12-05')], stage: 'pre_hire' },
    { name: 'a relationship in force', inForce: 1, history: [span('2024-01-02')], stage: 'worker' },
    { name: 'the first day of a relationship', inForce: 1, history: [span('2026-11-14')], stage: 'worker' },
    { name: 'one relationship that ended', inForce: 0, history: [span('2020-03-02', '2025-06-30')], stage: 'former' },
    { name: 'every relationship ended', inForce: 0, history: [span('2015-01-05', '2018-02-28'), span('2020-03-02', '2026-11-13')], stage: 'former' },
    { name: 'one ended and one current', inForce: 1, history: [span('2018-01-02', '2020-12-31'), span('2024-01-02')], stage: 'worker' },
    { name: 'one ended and the next not started yet', inForce: 0, history: [span('2018-01-02', '2025-12-31'), span('2027-01-04')], stage: 'worker' },
  ] as const;

  for (const item of cases) {
    it(`${item.name}: ${item.stage}`, () => {
      expect(actorStage({ inForce: item.inForce, history: item.history, today: TODAY })).toBe(item.stage);
    });
  }
});

describe('stageList', () => {
  it('defaults to workers only', () => {
    expect(stageList('huvela.sample.view', undefined)).toEqual(['worker']);
    expect(DEFAULT_STAGES).toEqual(['worker']);
  });

  it('orders a list, drops repeats and refuses a list without worker or with an unknown stage', () => {
    expect(stageList('huvela.sample.view', ['former', 'worker', 'former'])).toEqual(['worker', 'former']);
    expect(() => stageList('huvela.sample.view', ['pre_hire'])).toThrow(/always includes worker/);
    expect(() => stageList('huvela.sample.view', ['worker', 'guest'])).toThrow(/guest is not an Actor Stage/);
  });
});

describe('stageAllows', () => {
  it('confines a pre-hire and a former worker to the list, and nobody without a stage', () => {
    expect(stageAllows(['worker'], 'pre_hire')).toBe(false);
    expect(stageAllows(['worker'], 'former')).toBe(false);
    expect(stageAllows(['worker', 'former'], 'former')).toBe(true);
    expect(stageAllows(['worker'], 'worker')).toBe(true);
    expect(stageAllows(['worker'], null)).toBe(true);
  });
});
