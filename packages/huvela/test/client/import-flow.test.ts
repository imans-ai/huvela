/**
 * The pure part of the guided run page: the step a run is on, the automatic match of headers, the
 * mapping draft, the next row in error and the connector lines.
 */
import { describe, expect, it } from 'vitest';
import {
  RUN_STEPS, type StepInput, assignColumn, autoMatch, connectorPath, edgeAnchor, isNextErrorKey, mappingChanged, missingRequired, nextError, runSteps,
} from '../../app/kernel/import/flow';

const run = (input: Partial<StepInput> & Pick<StepInput, 'state'>): StepInput => ({
  counts: { rows: 4, errors: 0 },
  can: { map: false, commit: false },
  ...input,
});

const open = (steps: ReturnType<typeof runSteps>) => RUN_STEPS.filter(step => steps.reachable[step]);

describe('the steps follow the run state', () => {
  it('maps an upload, validates while the job works, shows errors, then the preview', () => {
    expect(runSteps(run({ state: 'draft', counts: { rows: 0, errors: 0 }, can: { map: true, commit: false } }))).toMatchObject({ current: 'map' });
    expect(open(runSteps(run({ state: 'draft', counts: { rows: 0, errors: 0 }, can: { map: true, commit: false } })))).toEqual(['upload', 'map']);
    expect(runSteps(run({ state: 'validating' })).current).toBe('validate');
    expect(open(runSteps(run({ state: 'validating' })))).toEqual(['upload', 'validate']);
    const withErrors = runSteps(run({ state: 'validated', counts: { rows: 10, errors: 3 }, can: { map: true, commit: false } }));
    expect(withErrors.current).toBe('validate');
    expect(open(withErrors)).toEqual(['upload', 'map', 'validate', 'preview']);
    const clean = runSteps(run({ state: 'validated', can: { map: true, commit: true } }));
    expect(clean.current).toBe('preview');
    expect(open(clean)).toEqual([...RUN_STEPS]);
  });

  it('ends on the commit step, committed, failed or reverted', () => {
    expect(runSteps(run({ state: 'committing' })).current).toBe('commit');
    expect(open(runSteps(run({ state: 'committed' })))).toEqual(['upload', 'validate', 'preview', 'commit']);
    expect(open(runSteps(run({ state: 'failed', can: { map: true, commit: false } })))).toEqual([...RUN_STEPS]);
    expect(runSteps(run({ state: 'reverted' })).current).toBe('commit');
  });

  it('a validated run with no rows stays on the validation', () => {
    expect(runSteps(run({ state: 'validated', counts: { rows: 0, errors: 0 }, can: { map: true, commit: false } }))).toMatchObject({ current: 'validate', reachable: { preview: false } });
  });
});

describe('autoMatch', () => {
  const columns = [
    { code: 'name', label: 'Nome' },
    { code: 'country', label: 'País' },
    { code: 'time_zone', label: 'Fuso horário' },
  ];

  it('matches by stable code first, bracketed or bare, then by the localised header without case or accents', () => {
    expect(autoMatch(['Nome [name]', 'COUNTRY', 'fuso   HORARIO', 'Notas'], columns, 'pt-BR')).toEqual(['name', 'country', 'time_zone', null]);
    expect(autoMatch(['time zone', 'pais'], columns, 'pt-BR')).toEqual(['time_zone', 'country']);
  });

  it('connects a column to one header at most, the code winning over the label', () => {
    expect(autoMatch(['Nome', 'Whatever [name]'], columns, 'pt-BR')).toEqual([null, 'name']);
    expect(autoMatch(['Nome', 'nome'], columns, 'pt-BR')).toEqual(['name', null]);
  });

  it('matches the label of the reader\'s language, whichever it is', () => {
    expect(autoMatch(['Zona horaria', 'Nombre'], [{ code: 'time_zone', label: 'Zona horaria' }, { code: 'name', label: 'Nombre' }], 'es')).toEqual(['time_zone', 'name']);
  });
});

describe('the mapping draft', () => {
  it('moves a column to the header it is dropped on', () => {
    expect(assignColumn(['name', null, 'country'], 1, 'name')).toEqual([null, 'name', 'country']);
    expect(assignColumn(['name', null], 0, null)).toEqual([null, null]);
  });

  it('names the required columns no header feeds', () => {
    const sheet = [{ code: 'name', required: true }, { code: 'notes', required: false }, { code: 'time_zone', required: true }];
    expect(missingRequired(['name', null], sheet)).toEqual(['time_zone']);
    expect(missingRequired(['time_zone', 'name'], sheet)).toEqual([]);
  });

  it('says whether the draft differs from what was saved', () => {
    const saved = [{ sheet: 's', columns: ['a', null] }];
    expect(mappingChanged(saved, [{ sheet: 's', columns: ['a', null] }])).toBe(false);
    expect(mappingChanged(saved, [{ sheet: 's', columns: [null, 'a'] }])).toBe(true);
    expect(mappingChanged(saved, [{ sheet: null, columns: ['a', null] }])).toBe(true);
  });
});

describe('next error', () => {
  const rows = [
    { issues: [] },
    { issues: [{ severity: 'warning' as const }] },
    { issues: [{ severity: 'error' as const }] },
    { issues: [] },
    { issues: [{ severity: 'warning' as const }, { severity: 'error' as const }] },
  ];

  it('moves to the next row in error and stops at the end', () => {
    expect(nextError(rows, -1)).toBe(2);
    expect(nextError(rows, 2)).toBe(4);
    expect(nextError(rows, 4)).toBeNull();
    expect(nextError([], -1)).toBeNull();
  });

  it('answers `]` alone, never while the user types', () => {
    const key = { key: ']', ctrlKey: false, metaKey: false, altKey: false };
    expect(isNextErrorKey(key, false)).toBe(true);
    expect(isNextErrorKey(key, true)).toBe(false);
    expect(isNextErrorKey({ ...key, ctrlKey: true }, false)).toBe(false);
    expect(isNextErrorKey({ ...key, key: '[' }, false)).toBe(false);
  });
});

describe('connector lines', () => {
  it('draws an S curve between two anchors relative to the board', () => {
    const origin = { left: 100, top: 50 };
    const from = edgeAnchor({ left: 100, right: 300, top: 60, height: 40 }, origin, 'right');
    const to = edgeAnchor({ left: 400, right: 600, top: 140, height: 20 }, origin, 'left');
    expect(from).toEqual({ x: 200, y: 30 });
    expect(to).toEqual({ x: 300, y: 100 });
    expect(connectorPath(from, to)).toBe('M 200 30 C 250 30, 250 100, 300 100');
  });
});
