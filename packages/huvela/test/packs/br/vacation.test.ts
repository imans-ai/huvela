/**
 * The `br` pack's Brazilian vacation (ADR 0031, ADR 0034) as golden cases: the acquisition replay
 * and the loss of the period under art. 133, proportional periods, the checks at their levels with
 * selling days and the late concession, the termination reading, and the January election of the
 * 13th-salary advance. Each case of `cases/*.json` cites the law and the dataset version it was
 * written against, and runs through the port implementations the pack registers. Points awaiting a
 * specialist carry their `needs-validation:` marker in the pack. Not legal advice.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ProgrammingCheckInput, RegimeInput, SettlementInput } from '../../../server/areas/time-off/ports';
import { contentHash } from '../../../server/kernel/country/ports';
import { LocalDate } from '../../../server/kernel/time';
import { BR_NEEDS_VALIDATION } from '../../../server/packs/br';
import {
  BR_VACATION_DATASET_VERSIONS, brCltVacationDataset, brEntitlementRegimes, brInternRecessDataset, brVacationRules,
} from '../../../server/packs/br/time-off';

interface GoldenCase<I, E> {
  readonly id: string;
  readonly regime: string;
  readonly law: readonly string[];
  readonly dataset: { readonly key: keyof typeof BR_VACATION_DATASET_VERSIONS; readonly version: string };
  readonly description: string;
  readonly input: I;
  readonly expected: E;
}

const CASES = join(__dirname, '../../../server/packs/br/time-off/cases');
const load = <I, E>(name: string): readonly GoldenCase<I, E>[] => JSON.parse(readFileSync(join(CASES, `${name}.json`), 'utf8')) as GoldenCase<I, E>[];

const evaluateCases = load<RegimeInput, { status: string; periods: readonly Record<string, unknown>[] }>('evaluate');
const reviewCases = load<ProgrammingCheckInput, { status: string; issues: readonly { code: string; level: string }[]; acceptances: readonly string[]; periods?: readonly Record<string, unknown>[] }>('review');
const settleCases = load<SettlementInput, { status: string; lots: readonly Record<string, unknown>[] }>('settle');

const regimes = brEntitlementRegimes.implementation;
const rules = brVacationRules.implementation;
const d = (text: string) => LocalDate.parse(text);

describe('every golden case', () => {
  it('cites the law and a dataset version the pack ships', () => {
    for (const item of [...evaluateCases, ...reviewCases, ...settleCases]) {
      expect(item.law.length, item.id).toBeGreaterThan(0);
      expect(BR_VACATION_DATASET_VERSIONS[item.dataset.key] as readonly string[], item.id).toContain(item.dataset.version);
    }
  });

  it('covers acquisition, the loss of the period, proportional periods, selling days, late concession and termination', () => {
    const laws = [...evaluateCases, ...reviewCases, ...settleCases].flatMap(item => item.law).join(' | ');
    for (const article of ['art. 130', 'art. 133', 'art. 134', 'art. 137', 'art. 143', 'art. 146']) expect(laws).toContain(article);
  });
});

describe('the datasets', () => {
  it('carry the hash of their content', () => {
    for (const dataset of [brCltVacationDataset, brInternRecessDataset]) {
      for (const version of dataset.dataset.versions) expect(version.hash, `${dataset.dataset.key} ${version.version}`).toBe(contentHash(version.content));
    }
  });
});

describe('time-off.regimes evaluate', () => {
  it.each(evaluateCases.map(item => [item.id, item] as const))('%s', (_id, item) => {
    const answer = regimes.evaluate(item.regime, item.input);
    expect(answer.status, item.description).toBe(item.expected.status);
    if (answer.status === 'unsupported') return;
    expect(answer.periods.map(period => period.sequence)).toEqual(item.expected.periods.map(period => period.sequence));
    item.expected.periods.forEach((expected, index) => expect(answer.periods[index], `${item.id} period ${String(expected.sequence)}`).toMatchObject(expected));
    expect(answer.pins.map(pin => pin.key)).toContain(item.dataset.key);
  });
});

describe('time-off.vacation review', () => {
  it.each(reviewCases.map(item => [item.id, item] as const))('%s', (_id, item) => {
    const answer = rules.review(item.input);
    expect(answer.status, item.description).toBe(item.expected.status);
    if (answer.status !== 'reviewed') return;
    const issues = answer.issues.map(issue => ({ code: issue.code, level: issue.level }));
    expect(issues, item.description).toEqual(expect.arrayContaining([...item.expected.issues]));
    expect(issues).toHaveLength(item.expected.issues.length);
    expect([...answer.acceptances].sort()).toEqual([...item.expected.acceptances].sort());
    item.expected.periods?.forEach((expected, index) => expect(answer.periods[index], `${item.id} period ${index + 1}`).toMatchObject(expected));
    for (const issue of answer.issues) expect(issue.reference, `${item.id} ${issue.code}`).toMatch(/\S/);
  });
});

describe('time-off.vacation settle', () => {
  it.each(settleCases.map(item => [item.id, item] as const))('%s', (_id, item) => {
    const answer = rules.settle(item.input);
    expect(answer.status, item.description).toBe(item.expected.status);
    if (answer.status !== 'settled') return;
    item.expected.lots.forEach(expected => expect(answer.lots.find(lot => lot.key === expected.key), `${item.id} ${String(expected.key)}`).toMatchObject(expected));
    for (const lot of answer.lots) expect(lot.days, 'days only, never an amount').toMatch(/^\d+(\.\d+)?$/);
  });
});

describe('the 13th-salary advance (Lei 4.749/1965, art. 2º, §2º; dataset time-off.clt-vacation 2017.1)', () => {
  // needs-validation: br.time-off.vacation-thirteenth-advance (the January window).
  it('may be asked for in January of the year, and not after', () => {
    expect(rules.thirteenthAdvance({ year: 2027, on: d('2027-01-20') })).toMatchObject({ open: true, from: '2027-01-01', to: '2027-01-31' });
    expect(rules.thirteenthAdvance({ year: 2027, on: d('2027-02-01') })).toMatchObject({ open: false });
    expect(rules.thirteenthAdvance({ year: 2027, on: d('2026-12-31') })).toMatchObject({ open: false });
  });
});

describe('the windows and the opening state', () => {
  it('sell at most a third of the period, asked fifteen days before it ends (CLT art. 143)', () => {
    expect(rules.windows({ regimeCode: 'br.clt_vacation', earnTo: d('2026-09-30'), entitledDays: 30, on: d('2026-07-01') }))
      .toMatchObject({ cashOutRequestBy: '2026-09-15', cashOutMaxDays: 10, noticeDays: 30, paymentDaysBefore: 2 });
    expect(rules.windows({ regimeCode: 'br.clt_vacation', earnTo: d('2026-09-30'), entitledDays: 24, on: d('2026-07-01') })).toMatchObject({ cashOutMaxDays: 8 });
    expect(rules.windows({ regimeCode: 'br.intern_recess', earnTo: d('2026-09-30'), entitledDays: 30, on: d('2026-07-01') })).toMatchObject({ cashOutRequestBy: null, cashOutMaxDays: 0, noticeDays: 0 });
  });

  it('reduce an opening period by the band of the unjustified absences it reports (CLT art. 130)', () => {
    expect(rules.openingReduction({ regimeCode: 'br.clt_vacation', unjustifiedAbsences: 3, on: d('2025-01-01') })).toBe(0);
    expect(rules.openingReduction({ regimeCode: 'br.clt_vacation', unjustifiedAbsences: 7, on: d('2025-01-01') })).toBe(-6);
    expect(rules.openingReduction({ regimeCode: 'br.intern_recess', unjustifiedAbsences: 40, on: d('2025-01-01') })).toBe(0);
  });

  it('refuse an opening row that sells more than a third or starts before admission', () => {
    const row = { regimeCode: 'br.clt_vacation', relationshipStart: d('2020-03-02'), sequence: 6, earnFrom: d('2025-03-02'), daysTaken: 10, daysSold: 0, unjustifiedAbsences: 0, cutoverDate: d('2026-11-14') };
    expect(rules.checkOpening(row)).toEqual([]);
    expect(rules.checkOpening({ ...row, daysSold: 11 }).map(issue => issue.column)).toEqual(['days_sold']);
    expect(rules.checkOpening({ ...row, earnFrom: d('2019-01-01') }).map(issue => issue.column)).toEqual(['earn_from']);
  });
});

describe('the specialist points', () => {
  it('are on the pack\'s list', () => {
    const ids = BR_NEEDS_VALIDATION.map(entry => entry.id).filter(id => id.startsWith('br.time-off.vacation-'));
    expect(ids).toEqual(expect.arrayContaining(['br.time-off.vacation-more-than-32', 'br.time-off.vacation-benefit-six-months', 'br.time-off.vacation-late-days', 'br.time-off.vacation-cash-out']));
  });
});
