/**
 * The job architecture matrix's pure rules: Jobs placed by family and level, track bands, family
 * groups as row bands, the comparable-rank guide (display only), the list by level for a phone,
 * the keyboard across cells and the region state; and the Job form filled from a cell.
 */
import { describe, expect, it } from 'vitest';
import {
  alignedLevels, cellItems, familyLevels, jobMatrix, jobsIn, matrixMove, matrixStatus,
} from '../../app/areas/org/structure/matrix';
import { type CareerTrack, type JobFamilyRow, type JobLevelRow, type JobRow, NONE, jobFormState } from '../../app/areas/org/structure/model';

const family = (id: string, name: string, extra: Partial<JobFamilyRow> = {}): JobFamilyRow => ({
  id, code: id.toUpperCase(), name, description: null, parentId: null, parentName: null, isGroup: false,
  activeFrom: '2020-01-01', activeUntil: null, active: true, jobCount: 0, version: 1, ...extra,
});

const level = (id: string, track: CareerTrack, rankInTrack: number, comparableRank: number | null, extra: Partial<JobLevelRow> = {}): JobLevelRow => ({
  id, code: id.toUpperCase(), name: id, track, rankInTrack, comparableRank, scopeText: null,
  activeFrom: '2020-01-01', activeUntil: null, active: true, jobCount: 0, rankLocked: false, version: 1, ...extra,
});

const job = (id: string, title: string, familyId: string | null, levelId: string | null, extra: Partial<JobRow> = {}): JobRow => ({
  id, code: id.toUpperCase(), title, description: null, usableAsFunction: false, familyId, levelId, summary: null, responsibilities: [],
  requirements: null, workingConditions: null, packData: {}, internallyVisible: true, legalEntityId: null, legalEntityName: null, deactivatedOn: null,
  active: true, on: '2026-11-14', from: '2020-01-01', to: null, nextChangeOn: null, version: 1, ...extra,
});

/** Three families (two in a group, one alone), five levels on two tracks, and empty cells. */
const families = [
  family('ops', 'Operações', { isGroup: true }),
  family('tech', 'Tecnologia'),
  family('prod', 'Produção', { parentId: 'ops', parentName: 'Operações' }),
  family('qual', 'Qualidade', { parentId: 'ops', parentName: 'Operações' }),
  family('old', 'Antiga', { active: false }),
];
const levels = [
  level('m1', 'management', 1, 4),
  level('p1', 'individual_contributor', 3, 3),
  level('o1', 'individual_contributor', 1, 1),
  level('o2', 'individual_contributor', 2, 2),
  level('m2', 'management', 2, 5),
  level('x', 'executive', 1, 7, { active: false }),
];
const jobs = [
  job('op', 'Operador de produção', 'prod', 'o1'),
  job('ap', 'Aprendiz industrial', 'prod', 'o1'),
  job('qa', 'Analista da qualidade', 'qual', 'p1'),
  job('dev', 'Desenvolvedor', 'tech', 'p1'),
  job('lead', 'Líder de turno', null, null),
  job('gone', 'Cargo encerrado', 'tech', 'o1', { active: false }),
  job('grouped', 'Cargo no grupo', 'ops', 'o1'),
];

const matrix = jobMatrix({ families, levels, jobs });

describe('the job matrix', () => {
  it('puts active levels in columns by track then rank, with one band per track', () => {
    expect(matrix.columns.map(column => column.id)).toEqual(['o1', 'o2', 'p1', 'm1', 'm2']);
    expect(matrix.bands).toEqual([{ track: 'individual_contributor', span: 3 }, { track: 'management', span: 2 }]);
  });

  it('puts active families in rows under their group, families without a group last, and no group as a row', () => {
    expect(matrix.groups.map(group => [group.group?.name ?? null, group.families.map(row => row.id)])).toEqual([
      ['Operações', ['prod', 'qual']],
      [null, ['tech']],
    ]);
    expect(matrix.rows.map(row => row.id)).toEqual(['prod', 'qual', 'tech']);
  });

  it('places each active Job in its cell by title, and leaves the rest unplaced rather than guessing', () => {
    expect(jobsIn(matrix, 'prod', 'o1').map(row => row.id)).toEqual(['ap', 'op']);
    expect(jobsIn(matrix, 'tech', 'p1').map(row => row.id)).toEqual(['dev']);
    expect(jobsIn(matrix, 'tech', 'o1')).toEqual([]);
    expect(jobsIn(matrix, 'qual', 'm2')).toEqual([]);
    expect(matrix.unplaced.map(row => row.id)).toEqual(['grouped', 'lead']);
  });

  it('lines up levels of the same comparable rank across tracks, for display only', () => {
    const shared = jobMatrix({ families, levels: [...levels, level('p2', 'individual_contributor', 4, 4)], jobs });
    expect([...alignedLevels(shared.columns, 'm1')].sort()).toEqual(['m1', 'p2']);
    expect([...alignedLevels(shared.columns, 'o1')]).toEqual(['o1']);
    expect(alignedLevels(shared.columns, null).size).toBe(0);
    expect(alignedLevels([level('n', 'management', 1, null)], 'n').size).toBe(0);
  });

  it('gives one family as a list by level, each track in order and an empty level kept', () => {
    const tracks = familyLevels(matrix, 'prod');
    expect(tracks.map(track => track.track)).toEqual(['individual_contributor', 'management']);
    expect(tracks[0]?.levels.map(row => [row.level.id, row.jobs.length])).toEqual([['o1', 2], ['o2', 0], ['p1', 0]]);
    expect(tracks[1]?.levels.map(row => row.level.id)).toEqual(['m1', 'm2']);
  });
});

describe('the keyboard across cells', () => {
  /** Two rows by three columns; the first cell holds two Jobs and "Add a Job here". */
  const counts = [[3, 1, 1], [1, 2, 1]];
  const shape = { rows: 2, columns: 3, items: (row: number, column: number) => counts[row]?.[column] ?? 1 };

  it('moves left and right between cells, to the first target, and stops at the edges', () => {
    expect(matrixMove({ row: 0, column: 0, item: 2 }, 'ArrowRight', shape)).toEqual({ row: 0, column: 1, item: 0 });
    expect(matrixMove({ row: 0, column: 2, item: 0 }, 'ArrowRight', shape)).toEqual({ row: 0, column: 2, item: 0 });
    expect(matrixMove({ row: 0, column: 0, item: 0 }, 'ArrowLeft', shape)).toEqual({ row: 0, column: 0, item: 0 });
  });

  it('walks the targets of a cell up and down before crossing into the next row', () => {
    expect(matrixMove({ row: 0, column: 0, item: 0 }, 'ArrowDown', shape)).toEqual({ row: 0, column: 0, item: 1 });
    expect(matrixMove({ row: 0, column: 0, item: 2 }, 'ArrowDown', shape)).toEqual({ row: 1, column: 0, item: 0 });
    expect(matrixMove({ row: 1, column: 0, item: 0 }, 'ArrowUp', shape)).toEqual({ row: 0, column: 0, item: 2 });
    expect(matrixMove({ row: 1, column: 1, item: 1 }, 'ArrowDown', shape)).toEqual({ row: 1, column: 1, item: 1 });
  });

  it('goes to the ends of a row with Home and End, and leaves other keys alone', () => {
    expect(matrixMove({ row: 1, column: 1, item: 1 }, 'Home', shape)).toEqual({ row: 1, column: 0, item: 0 });
    expect(matrixMove({ row: 1, column: 0, item: 0 }, 'End', shape)).toEqual({ row: 1, column: 2, item: 0 });
    expect(matrixMove({ row: 0, column: 0, item: 0 }, 'Enter', shape)).toBeNull();
    expect(matrixMove({ row: 0, column: 0, item: 0 }, 'ArrowDown', { rows: 0, columns: 0, items: () => 1 })).toBeNull();
  });

  it('counts a cell\'s targets, and gives an empty cell one so that it can still be reached', () => {
    expect(cellItems(2, true)).toBe(3);
    expect(cellItems(0, true)).toBe(1);
    expect(cellItems(0, false)).toBe(1);
    expect(cellItems(2, false)).toBe(2);
  });
});

describe('the matrix region', () => {
  const ready = { families: 'ready', levels: 'ready', jobs: 'ready' } as const;

  it('is ready with families and levels, even without Jobs', () => {
    expect(matrixStatus({ ...ready, jobs: 'empty' }, matrix)).toBe('ready');
  });

  it('is empty without a family row or a level column', () => {
    expect(matrixStatus({ ...ready, levels: 'empty' }, jobMatrix({ families, levels: [], jobs }))).toBe('empty');
    expect(matrixStatus(ready, jobMatrix({ families: [families[0]!], levels, jobs }))).toBe('empty');
    expect(matrixStatus(ready, null)).toBe('empty');
  });

  it('shows a refusal, a failure or loading from any read before anything else', () => {
    expect(matrixStatus({ ...ready, jobs: 'no-access' }, matrix)).toBe('no-access');
    expect(matrixStatus({ ...ready, levels: 'error', jobs: 'loading' }, matrix)).toBe('error');
    expect(matrixStatus({ ...ready, families: 'loading' }, matrix)).toBe('loading');
  });
});

describe('"Add a Job here"', () => {
  it('fills a new Job\'s family and level, and never changes a Job being edited', () => {
    expect(jobFormState(null, { on: '2026-11-14', familyId: 'prod', levelId: 'o2' })).toMatchObject({ familyId: 'prod', levelId: 'o2', validFrom: '2026-11-14' });
    expect(jobFormState(null, { on: '2026-11-14' })).toMatchObject({ familyId: NONE, levelId: NONE });
    expect(jobFormState(job('qa', 'Analista', null, null), { on: '2026-11-14', familyId: 'prod', levelId: 'o2' })).toMatchObject({ familyId: NONE, levelId: NONE });
  });
});
