/**
 * The pure helpers of the Movement screens (`app/areas/people/movements`): the fact group a step
 * edits, the groups a type shows, how a preview value reads, a career-history chapter as fact
 * lanes, and what the consequence panel draws.
 */
import { describe, expect, it } from 'vitest';
import {
  FORM_TYPES, MANAGER_TYPES, type MovementGroupView, consequenceDiff, findingTarget, groupsOfType, previewText, stepGroupCode,
} from '../../app/areas/people/movements/engine/types';
import { chapterLanes, labelText } from '../../app/areas/people/movements/history/lanes';
import type { HistoryChapter, HistoryEntry } from '../../app/areas/people/movements/history/types';

describe('the Movement form helpers', () => {
  it('reads the fact group of a step from its id', () => {
    expect(stepGroupCode('relationships-placement.assignment')).toBe('assignment');
    expect(stepGroupCode('pay-core.base_pay')).toBe('base_pay');
  });

  it('shows the must groups of a type first, then its may groups', () => {
    expect(groupsOfType('job_change')[0]).toBe('assignment');
    expect(groupsOfType('reporting_change')).toEqual(['reporting_line']);
    expect(FORM_TYPES).not.toContain('hire');
    expect(MANAGER_TYPES.every(type => (FORM_TYPES as readonly string[]).includes(type))).toBe(true);
  });

  it('reads a preview value as text', () => {
    expect(previewText(null)).toBe('—');
    expect(previewText('40')).toBe('40');
    expect(previewText([{ costCentreId: 'c1', share: '1' }])).toBe('c1 · 1');
  });
});

const t = (key: string, params?: Record<string, unknown>) => (params ? `${key} ${JSON.stringify(params)}` : key);

function movement(id: string, date: string, groups: string[], extra: Partial<Extract<HistoryEntry, { source: 'movement' }>> = {}): HistoryEntry {
  return {
    source: 'movement', id, date, type: 'transfer', state: 'applied', reasonCode: null, reasonClass: 'lateral', corrected: false, correction: false, correctsMovementId: null,
    groups: groups.map(code => ({ code, labelKey: code, hidden: code === 'base_pay', label: [] })), migrated: false, ...extra,
  };
}

const chapter: HistoryChapter = {
  relationshipId: 'r1',
  legalEntity: { id: 'le', name: 'Taruvel' },
  kind: 'employee',
  start: '2021-07-15',
  end: null,
  predecessorRelationshipId: null,
  entries: [
    movement('hire', '2021-07-15', ['work_setting', 'base_pay'], { type: 'hire', reasonClass: null }),
    movement('move', '2023-11-06', ['work_setting']),
    movement('fix', '2023-11-06', ['work_setting'], { correction: true, state: 'cancelled' }),
    { source: 'contribution', id: 'c:1', contributor: 'c', date: '2022-01-01', titleKey: 'x', params: {}, migrated: true },
  ],
  lanes: [
    {
      code: 'work_setting',
      labelKey: 'lane.work_setting',
      hidden: false,
      periods: [
        { id: 'p1', from: '2021-07-15', to: '2023-11-06', hidden: false, label: [{ text: 'São Paulo' }, { key: 'arrangement.on_site' }], movementId: null, imported: true, corrected: false },
        { id: 'p2', from: '2023-11-06', to: null, hidden: false, label: [{ text: 'São Paulo' }, { key: 'hours', params: { hours: '40' } }], movementId: 'move', imported: false, corrected: true },
      ],
    },
    { code: 'base_pay', labelKey: 'lane.base_pay', hidden: true, periods: [{ id: 'p3', from: '2021-07-15', to: null, hidden: true, label: [], movementId: 'hire', imported: false, corrected: false }] },
  ],
};

describe('a career-history chapter as fact lanes', () => {
  it('puts a period\'s words together in the reader\'s language', () => {
    expect(labelText([{ text: 'São Paulo' }, { key: 'hours', params: { hours: '40' } }], t)).toBe('São Paulo · hours {"hours":"40"}');
  });

  it('draws a lane per fact group, imported and corrected periods labelled, a hidden one as a placeholder', () => {
    const { lanes } = chapterLanes(chapter, { t, today: '2026-11-14' });
    expect(lanes.map(lane => [lane.id, lane.label])).toEqual([['work_setting', 'lane.work_setting'], ['base_pay', 'lane.base_pay']]);
    const [imported, corrected] = lanes[0]!.segments;
    expect(imported).toMatchObject({ label: 'São Paulo · arrangement.on_site · huvela.people.movements_history.lanes.imported', pattern: 'dashed', tone: 'primary' });
    expect(imported!.href).toBeUndefined();
    expect(corrected).toMatchObject({ label: expect.stringContaining('huvela.people.movements_history.lanes.corrected'), pattern: 'striped', href: '/huvela/people/movements/move' });
    expect(lanes[1]!.segments[0]).toMatchObject({ label: 'huvela.people.movements_history.lanes.hidden', tone: 'neutral', details: ['huvela.people.movements_history.lanes.hidden_reason'] });
  });

  it('puts each Movement as a marker on the lanes it changed, labelled with its reason class, opening its page', () => {
    const { lanes } = chapterLanes(chapter, { t, today: '2026-11-14' });
    expect(lanes[0]!.markers!.map(marker => [marker.id, marker.on, marker.label])).toEqual([
      ['hire:work_setting', '2021-07-15', 'huvela.people.movements_engine.types.hire'],
      ['move:work_setting', '2023-11-06', 'huvela.people.relationships_core.reasons.lateral'],
      ['fix:work_setting', '2023-11-06', 'huvela.people.relationships_core.reasons.lateral'],
    ]);
    expect(lanes[0]!.markers![2]!.details).toEqual(['huvela.people.movements_engine.correction_of {"type":"huvela.people.movements_engine.types.transfer"}', 'huvela.people.movements_engine.states.cancelled']);
    expect(lanes[0]!.markers![1]!.href).toBe('/huvela/people/movements/move');
    // A hidden group still has the Movement's marker: "pay change" without its amount.
    expect(lanes[1]!.markers!.map(marker => marker.id)).toEqual(['hire:base_pay']);
  });

  it('spans the relationship to today, past a change ahead, or to the day after its last day', () => {
    expect(chapterLanes(chapter, { t, today: '2026-11-14' }).span).toEqual({ from: '2021-07-15', to: '2026-11-15' });
    const ahead = { ...chapter, entries: [...chapter.entries, movement('later', '2026-12-14', ['work_setting'])] };
    expect(chapterLanes(ahead, { t, today: '2026-11-14' }).span).toEqual({ from: '2021-07-15', to: '2027-01-14' });
    expect(chapterLanes({ ...chapter, end: '2025-03-31' }, { t, today: '2026-11-14' }).span).toEqual({ from: '2021-07-15', to: '2025-04-01' });
  });
});

describe('the consequence panel helpers', () => {
  const group = (code: string, preview: MovementGroupView['preview']): MovementGroupView => ({ code, labelKey: `groups.${code}`, dataClass: 'employment', before: null, after: null, preview });

  it('turns each fact group into a diff group, a row changed when its text differs', () => {
    const copy = { t: (key: string, params?: Record<string, unknown>) => (params ? `label:${key} ${JSON.stringify(params)}` : `label:${key}`), date: (date: string) => `on ${date}` };
    const groups = consequenceDiff([
      group('assignment', [
        { field: 'jobId', before: 'j1', after: 'j2', labelKey: 'fields.job', beforeWords: [{ text: 'Analista' }], afterWords: [{ text: 'Líder' }] },
        { field: 'unitId', before: 'u1', after: 'u1', labelKey: 'fields.unit', beforeWords: [{ text: 'Qualidade' }], afterWords: [{ text: 'Qualidade' }] },
      ]),
      group('contract_terms', [
        { field: 'weeklyHours', before: null, after: '40', labelKey: 'fields.hours', beforeWords: null, afterWords: [{ key: 'hours', params: { hours: '40' } }] },
        { field: 'plannedEnd', before: null, after: '2027-01-31', labelKey: 'fields.end', beforeWords: null, afterWords: [{ date: '2027-01-31' }] },
      ]),
      // A group the server does not name: the field in words and its plain value.
      group('base_pay', [{ field: 'payScheduleId', before: null, after: 'monthly', labelKey: null, beforeWords: null, afterWords: null }]),
    ], copy);
    expect(groups).toEqual([
      {
        key: 'assignment',
        label: 'label:groups.assignment',
        rows: [{ label: 'label:fields.job', before: 'Analista', after: 'Líder', changed: true }, { label: 'label:fields.unit', before: 'Qualidade', after: 'Qualidade', changed: false }],
      },
      {
        key: 'contract_terms',
        label: 'label:groups.contract_terms',
        rows: [
          { label: 'label:fields.hours', before: '—', after: 'label:hours {"hours":"40"}', changed: true },
          { label: 'label:fields.end', before: '—', after: 'on 2027-01-31', changed: true },
        ],
      },
      { key: 'base_pay', label: 'label:groups.base_pay', rows: [{ label: 'Pay schedule', before: '—', after: 'monthly', changed: true }] },
    ]);
  });

  it('points a finding at its fact group, and nowhere for the review or the Movement as a whole', () => {
    expect(findingTarget({ group: 'assignment' })).toBe('movement-group-assignment');
    expect(findingTarget({ group: 'review' })).toBeNull();
    expect(findingTarget({ group: 'movement' })).toBeNull();
  });
});
