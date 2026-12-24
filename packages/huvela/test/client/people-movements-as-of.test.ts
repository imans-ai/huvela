/**
 * The pure helpers of the dated Movement screens: the Person Record's `?asOf=`, the ticks of the
 * Movement form's effective date and of the record's date, the header's facts on a day, and the
 * route a Movement would take as a stage track.
 */
import { describe, expect, it } from 'vitest';
import { followsAsOf, readAsOf, withAsOf } from '../../app/areas/people/frames/as-of';
import { type RouteWords, routeStages, routeSummary } from '../../app/areas/people/movements/engine/route-track';
import type { RoutePreviewView } from '../../app/areas/people/movements/engine/types';
import { around, changeTicks, entriesUntil, factsOn, firstDay, movementTicks } from '../../app/areas/people/movements/history/as-of';
import type { CareerHistoryView, HistoryChapter, HistoryEntry, HistoryLane } from '../../app/areas/people/movements/history/types';
import { labelText } from '../../app/areas/people/movements/history/lanes';

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);
const TODAY = '2026-11-14';

describe('the record date in the URL', () => {
  it('reads a calendar date from ?asOf= and treats anything else, and today, as today', () => {
    expect(readAsOf('2024-03-01', TODAY)).toBe('2024-03-01');
    expect(readAsOf(['2023-01-31', '2024-01-01'], TODAY)).toBe('2023-01-31');
    expect(readAsOf(TODAY, TODAY)).toBeNull();
    expect(readAsOf('2024-02-30', TODAY)).toBeNull();
    expect(readAsOf('yesterday', TODAY)).toBeNull();
    expect(readAsOf(undefined, TODAY)).toBeNull();
  });

  it('sets or removes asOf and keeps the other keys', () => {
    expect(withAsOf({ tab: 'movements-history.history' }, '2024-03-01', TODAY)).toEqual({ tab: 'movements-history.history', asOf: '2024-03-01' });
    expect(withAsOf({ tab: 'x', asOf: '2024-03-01' }, null, TODAY)).toEqual({ tab: 'x' });
    expect(withAsOf({ asOf: '2024-03-01' }, TODAY, TODAY)).toEqual({});
  });

  it('knows which tabs follow the date', () => {
    expect(followsAsOf({ followsAsOf: true })).toBe(true);
    expect(followsAsOf({})).toBe(false);
  });
});

const lane = (code: string, periods: Array<[string, string | null, string]>, hidden = false): HistoryLane => ({
  code,
  labelKey: `lane.${code}`,
  hidden,
  periods: periods.map(([from, to, text], index) => ({
    id: `${code}-${index}`, from, to, hidden, label: hidden ? [] : [{ text }], movementId: null, imported: false, corrected: false,
  })),
});

function movement(id: string, date: string, extra: Partial<Extract<HistoryEntry, { source: 'movement' }>> = {}): HistoryEntry {
  return {
    source: 'movement', id, date, type: 'transfer', state: 'applied', reasonCode: null, reasonClass: null, corrected: false, correction: false, correctsMovementId: null,
    groups: [], migrated: false, ...extra,
  };
}

const chapter: HistoryChapter = {
  relationshipId: 'r1',
  legalEntity: { id: 'le1', name: 'Taruvel Comércio' },
  kind: 'employee',
  start: '2021-07-01',
  end: null,
  predecessorRelationshipId: null,
  entries: [
    movement('m3', '2025-09-01', { type: 'job_change' }),
    movement('m2', '2023-04-10'),
    movement('m2c', '2023-04-10', { type: 'transfer', correction: true }),
    movement('m1', '2022-02-01', { type: 'contract_change', state: 'cancelled' }),
  ],
  lanes: [
    lane('status', [['2021-07-01', null, 'Active']]),
    lane('assignment', [['2021-07-01', '2023-04-10', 'Analyst · Marketing'], ['2023-04-10', null, 'Coordinator · Marketing']]),
    lane('work_setting', [['2021-07-01', '2023-04-10', 'On site'], ['2023-04-10', null, 'Hybrid']]),
    lane('base_pay', [['2021-07-01', '2025-09-01', ''], ['2025-09-01', null, '']], true),
  ],
};

const earlier: HistoryChapter = {
  ...chapter,
  relationshipId: 'r0',
  start: '2018-01-15',
  end: '2020-12-31',
  entries: [movement('m0', '2019-05-01', { type: 'job_change' })],
  lanes: [lane('status', [['2018-01-15', '2021-01-01', 'Active']])],
};

const view: CareerHistoryView = { audience: 'hr', includeAll: false, chapters: [earlier, chapter] };

describe('the ticks of the dated controls', () => {
  it('marks the days a relationship\'s facts change, one tick a day, the first day as its start', () => {
    expect(changeTicks(chapter, t)).toEqual([
      { date: '2021-07-01', label: 'huvela.people.movements_history.as_of.start' },
      { date: '2023-04-10', label: 'lane.assignment · lane.work_setting' },
      { date: '2025-09-01', label: 'lane.base_pay' },
    ]);
  });

  it('marks the days of a Person\'s Movements across relationships, leaving cancelled ones out', () => {
    const ticks = movementTicks(view, t);
    expect(ticks.map(tick => tick.date)).toEqual(['2019-05-01', '2023-04-10', '2025-09-01']);
    expect(ticks[1]!.label).toContain(' · ');
    expect(firstDay(view)).toBe('2018-01-15');
    expect(firstDay({ ...view, chapters: [] })).toBeNull();
  });

  it('says what changes on a day, the last change before it and the next after it', () => {
    const ticks = changeTicks(chapter, t);
    expect(around(ticks, '2023-04-10')).toMatchObject({ on: { date: '2023-04-10' }, before: { date: '2021-07-01' }, after: { date: '2025-09-01' } });
    expect(around(ticks, '2026-01-01')).toMatchObject({ on: null, before: { date: '2025-09-01' }, after: null });
  });
});

describe('the record on a day', () => {
  it('uses the reader’s locale for salary and translates the pay unit', () => {
    const text = labelText([{ money: { amount: '5832.00', currency: 'BRL' } }, { key: 'huvela.pay.base.units.monthly' }], () => 'Mensal', 'pt-BR');
    expect(text.replaceAll('\u00a0', ' ')).toBe('R$ 5.832,00 · Mensal');
  });
  it('gives the header facts of each relationship in force, a hidden group as a placeholder', () => {
    expect(factsOn(view, '2023-04-09', t)).toEqual([{
      relationshipId: 'r1',
      legalEntity: 'Taruvel Comércio',
      kind: 'employee',
      facts: [
        { code: 'status', label: 'lane.status', value: 'Active' },
        { code: 'assignment', label: 'lane.assignment', value: 'Analyst · Marketing' },
        { code: 'work_setting', label: 'lane.work_setting', value: 'On site' },
      ],
    }]);
    expect(factsOn(view, '2023-04-10', t)[0]!.facts[1]).toMatchObject({ value: 'Coordinator · Marketing' });
    expect(factsOn(view, '2020-12-31', t).map(item => item.relationshipId)).toEqual(['r0']);
    expect(factsOn(view, '2021-03-01', t)).toEqual([]);
    const hiddenView: CareerHistoryView = { ...view, chapters: [{ ...chapter, lanes: [lane('assignment', [['2021-07-01', null, 'x']], true)] }] };
    expect(factsOn(hiddenView, '2024-01-01', t)[0]!.facts).toEqual([{ code: 'assignment', label: 'lane.assignment', value: null }]);
  });

  it('keeps the entries up to the day, all of them for today', () => {
    expect(entriesUntil(chapter.entries, '2023-04-10').map(entry => entry.id)).toEqual(['m2', 'm2c', 'm1']);
    expect(entriesUntil(chapter.entries, null)).toHaveLength(4);
  });
});

const words: RouteWords = {
  stageName: stage => (stage.label ?? stage.key).toUpperCase(),
  quorum: stage => `quorum:${stage.quorum.kind}`,
  fallback: 'fallback',
  soleAuthority: 'sole',
  nobody: 'nobody',
  you: 'You',
  someone: 'someone',
  then: (previous, next) => `${previous}, then ${next}`,
};

const route: RoutePreviewView = {
  routeName: null,
  asOf: TODAY,
  stages: [
    { key: 'manager', label: null, decidedBy: 'sole_authority', quorum: { kind: 'all' }, approvers: [{ personId: 'p1', name: 'Bia Boss', you: true }] },
    { key: 'committee', label: 'Committee', decidedBy: 'seats', quorum: { kind: 'n', count: 2 }, approvers: [{ personId: 'p2', name: 'Ana', you: false }, { personId: 'p3', name: null, you: false }, { personId: 'p4', name: 'Rui', you: false }] },
    { key: 'hr', label: 'HR', decidedBy: 'seats', quorum: { kind: 'any' }, approvers: [{ personId: 'p5', name: 'Helena', you: false }] },
    { key: 'payroll', label: 'Payroll', decidedBy: 'blocked', quorum: { kind: 'any' }, approvers: [] },
  ],
};

describe('the route a Movement would take', () => {
  it('draws every stage waiting with its named approvers, the requester as "You" and a stage nobody can decide as blocked', () => {
    const stages = routeStages(route, words);
    expect(stages.map(stage => [stage.id, stage.label, stage.state, stage.stateLabel])).toEqual([
      ['manager', 'MANAGER', 'waiting', 'sole'],
      ['committee', 'COMMITTEE', 'waiting', 'quorum:n'],
      ['hr', 'HR', 'waiting', 'quorum:any'],
      ['payroll', 'PAYROLL', 'blocked', 'nobody'],
    ]);
    expect(stages[0]!.actors).toEqual([{ name: 'You' }]);
    expect(stages[1]!.actors).toEqual([{ name: 'Ana' }, { name: 'someone' }, { name: 'Rui' }]);
    expect(stages[1]!.quorum).toEqual({ needed: 2, of: 3 });
    expect(stages[2]!.quorum).toBeUndefined();
    expect(routeStages(null, words)).toEqual([]);
  });

  it('reads the route in one line', () => {
    expect(routeSummary({ ...route, stages: [route.stages[0]!, route.stages[2]!] }, words)).toBe('You, then HR');
    expect(routeSummary(route, words)).toBe('You, then COMMITTEE, then HR, then PAYROLL');
    expect(routeSummary(null, words)).toBe('');
  });
});
