import { describe, expect, it } from 'vitest';
import { arrange, cleanLabels, decodeCursor, encodeCursor, matchRank, mergePage, opensFor, problemOfRow } from './catalog';

describe('opensFor', () => {
  const self = { openers: ['self'] as const, stages: ['worker'] as const };
  it('opens a worker’s Service to a worker only, and a manager’s to someone with reports', () => {
    expect(opensFor(self, { stage: 'worker', manages: false })).toBe(true);
    expect(opensFor(self, { stage: 'former', manages: false })).toBe(false);
    expect(opensFor(self, { stage: 'pre_hire', manages: false })).toBe(false);
    expect(opensFor(self, { stage: null, manages: false })).toBe(false);
    const manager = { openers: ['manager'] as const, stages: ['worker'] as const };
    expect(opensFor(manager, { stage: 'worker', manages: false })).toBe(false);
    expect(opensFor(manager, { stage: 'worker', manages: true })).toBe(true);
    expect(opensFor({ openers: ['self'], stages: ['worker', 'former'] }, { stage: 'former', manages: false })).toBe(true);
  });
});

describe('arrange', () => {
  it('groups by category in the fixed order, orders inside, and features at most three', () => {
    const entry = (key: string, category: 'pay' | 'time_off' | 'my_data', position: number, extra: { order?: number; featured?: boolean } = {}) =>
      ({ key, category, position, order: extra.order ?? null, featured: extra.featured ?? false });
    const arranged = arrange([
      entry('a', 'pay', 0, { featured: true }),
      entry('b', 'time_off', 1, { featured: true }),
      entry('c', 'time_off', 2, { order: 1, featured: true }),
      entry('d', 'my_data', 3, { featured: true, order: 0 }),
    ]);
    expect(arranged.categories.map(group => [group.category, group.services.map(item => item.key)])).toEqual([
      ['my_data', ['d']],
      ['time_off', ['c', 'b']],
      ['pay', ['a']],
    ]);
    expect(arranged.featured.map(item => item.key)).toEqual(['d', 'c', 'a']);
  });
});

describe('cleanLabels', () => {
  it('trims, drops empty labels and refuses unknown locales and long labels', () => {
    expect(cleanLabels({ 'pt-br': '  Férias  ', 'en': '' })).toEqual({ labels: { 'pt-br': 'Férias' } });
    expect(cleanLabels({ fr: 'Congés' })).toEqual({ problem: 'unknown_locale', locale: 'fr' });
    expect(cleanLabels({ en: 'x'.repeat(121) })).toEqual({ problem: 'label_too_long', locale: 'en' });
  });
});

describe('matchRank', () => {
  it('ranks title matches before keyword matches, by word prefix', () => {
    const texts = { titles: ['pedir ferias'], keywords: ['descanso, folga'] };
    expect(matchRank('feri', texts)).toBe(0);
    expect(matchRank('pedir fer', texts)).toBe(0);
    expect(matchRank('folg', texts)).toBe(1);
    expect(matchRank('rias', texts)).toBeNull();
    expect(matchRank('', texts)).toBeNull();
  });
});

describe('My requests rows and pages', () => {
  const row = { id: '1', kind: 'request', title: 'Férias', state: 'in_progress', waitingForYou: false, restricted: false, to: '/huvela/me/time-off', updatedAt: '2026-11-02T10:00:00Z' };
  it('refuses a row that does not say whether it is restricted, or links outside Huvela', () => {
    expect(problemOfRow(row)).toBeNull();
    expect(problemOfRow({ ...row, restricted: undefined })).toMatch(/restricted/);
    expect(problemOfRow({ ...row, to: 'https://example.com' })).toMatch(/outside/);
    expect(problemOfRow({ ...row, title: { key: 'huvela.x' } })).toBeNull();
  });

  it('pages the merged rows newest first with an exact cursor', () => {
    const rows = [
      { key: 'a:1', updatedAt: '2026-11-03T00:00:00Z' },
      { key: 'b:1', updatedAt: '2026-11-02T00:00:00Z' },
      { key: 'a:2', updatedAt: '2026-11-02T00:00:00Z' },
      { key: 'b:2', updatedAt: '2026-11-01T00:00:00Z' },
    ];
    const first = mergePage(rows, null, 2);
    expect(first.items.map(item => item.key)).toEqual(['a:1', 'a:2']);
    expect(first.next).toEqual({ at: '2026-11-02T00:00:00Z', key: 'a:2' });
    const second = mergePage(rows, decodeCursor(encodeCursor(first.next!)), 2);
    expect(second.items.map(item => item.key)).toEqual(['b:1', 'b:2']);
    expect(second.next).toBeNull();
    expect(decodeCursor('not a cursor')).toBeNull();
  });
});
