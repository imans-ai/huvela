/**
 * The climate screens' pure client logic: the editor's order, ids, minutes and bank choices, which
 * mirror the server's; the forecast point the participation slider reads; the breakdown check; a
 * published count in words' parameters.
 */
import { describe, expect, it } from 'vitest';
import { type SeriesTrendView, cellNumber, trendRows } from '../../app/areas/climate/results/model';
import { countText, dimensionsProblem, forecastAt } from '../../app/areas/climate/rounds/model';
import { type BankItemView, type SurveyElement, availableByTheme, estimatedMinutes, itemIdOf, localized, moveElement, nextElementId } from '../../app/areas/climate/surveys/model';

const item = (key: string, theme: string, active = true): BankItemView => ({
  key, theme, type: 'scale', polarity: 'positive', text: { en: key }, options: [], active, origin: 'shipped', themeName: null, revision: 1,
});

describe('the Survey editor', () => {
  it('moves an element up or down, and leaves the ends alone', () => {
    expect(moveElement(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c']);
    expect(moveElement(['a', 'b', 'c'], 1, 1)).toEqual(['a', 'c', 'b']);
    expect(moveElement(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c']);
    expect(moveElement(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'b', 'c']);
  });

  it('gives a new element an unused id, and derives the engine ids as the server does', () => {
    const elements: SurveyElement[] = [{ kind: 'open', id: 'open_1', text: {} }, { kind: 'bank', key: 'bank.workload.3' }];
    expect(nextElementId(elements, 'open')).toBe('open_2');
    expect(nextElementId(elements, 'heading')).toBe('heading_1');
    expect(elements.map(itemIdOf)).toEqual(['x_open_1', 'b_workload_3']);
  });

  it('estimates the minutes: 12 seconds a closed question and a minute an open one, rounded up', () => {
    expect(estimatedMinutes([{ kind: 'bank', key: 'bank.enps.1' }, { kind: 'open', id: 'reason', text: {} }])).toBe(2);
    expect(estimatedMinutes(Array.from({ length: 37 }, (_, n) => ({ kind: 'bank' as const, key: `bank.x.${n}` })))).toBe(8);
  });

  it('offers the active bank items not yet in the Survey, grouped by Theme', () => {
    const bank = [item('bank.workload.1', 'workload'), item('bank.workload.2', 'workload'), item('bank.growth.1', 'growth'), item('bank.growth.2', 'growth', false)];
    expect(availableByTheme(bank, [{ kind: 'bank', key: 'bank.workload.1' }]).map(group => [group.theme, group.items.map(entry => entry.key)])).toEqual([
      ['workload', ['bank.workload.2']],
      ['growth', ['bank.growth.1']],
    ]);
  });

  it('reads a text in the reader\'s locale, then Portuguese', () => {
    expect(localized({ 'pt-br': 'Olá', 'en': 'Hello' }, 'en')).toBe('Hello');
    expect(localized({ 'pt-br': 'Olá' }, 'es')).toBe('Olá');
    expect(localized(null, 'en')).toBe('');
  });
});

describe('the Round wizard', () => {
  it('reads the forecast point nearest the slider', () => {
    const forecast = [10, 20, 30].map(participation => ({ participation, hidden: 30 - participation, cells: 30, nothing: false }));
    expect(forecastAt(forecast, 20)).toMatchObject({ participation: 20, hidden: 10 });
    expect(forecastAt(forecast, 26)).toMatchObject({ participation: 30 });
    expect(forecastAt([], 50)).toBeNull();
  });

  it('allows at most four breakdowns, and Reporting Groups only with the unit', () => {
    expect(dimensionsProblem(['unit_top', 'reporting_group'])).toBeNull();
    expect(dimensionsProblem(['reporting_group'])).toBe('reporting_group_needs_unit_top');
    expect(dimensionsProblem(['unit_top', 'reporting_group', 'legal_entity', 'tenure_band', 'establishment'])).toBe('too_many_dimensions');
  });

  it('tells an exact count from a range', () => {
    expect(countText({ exact: 27 })).toEqual({ kind: 'exact', from: 27, below: null });
    expect(countText({ from: 10, below: 20 })).toEqual({ kind: 'range', from: 10, below: 20 });
    expect(countText({ from: 100, below: null })).toEqual({ kind: 'open', from: 100, below: null });
    expect(countText(null).kind).toBe('none');
  });
});

describe('released results', () => {
  it('keeps a real zero visible without substituting zero for a hidden score or an unavailable benchmark', () => {
    const zero = { state: 'value', value: 0, delta: null, vsTotal: null } as const;
    expect(cellNumber(zero, 'value')).toBe(0);
    expect(cellNumber(zero, 'difference')).toBeNull();
    expect(cellNumber({ state: 'hidden', minimum: 10 }, 'value')).toBeNull();
  });

  it('leaves a gap in the trend where the Theme was not released', () => {
    const trend: SeriesTrendView = {
      seriesId: 'pulse',
      rounds: [{ roundId: 'early', closedAt: null, outcome: 'released' }, { roundId: 'later', closedAt: null, outcome: 'released' }],
      themes: [],
      enpsAsked: false,
      lines: [{ key: 'total', depth: 0, labels: [], points: [
        { roundId: 'early', themes: {}, enps: null },
        { roundId: 'later', themes: { workload: 0 }, enps: null },
      ] }],
    };
    expect(trendRows(trend, 'workload', trend.lines)).toEqual([{ round: 'early', total: null }, { round: 'later', total: 0 }]);
  });
});
