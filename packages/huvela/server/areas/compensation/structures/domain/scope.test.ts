import { describe, expect, it } from 'vitest';
import type { StructureScope } from '../schema';
import { containedIn, covers, firstConflict, overlaps, resolve } from './scope';

const scope = (input: Partial<StructureScope> & { legalEntityIds: readonly string[] }): StructureScope => ({
  establishmentIds: [], workLocationIds: [], kinds: [], ...input,
});

const entity = scope({ legalEntityIds: ['le-1'] });
const saoPaulo = scope({ legalEntityIds: ['le-1'], establishmentIds: ['sp'] });
const manaus = scope({ legalEntityIds: ['le-1'], establishmentIds: ['mao'] });
const plant = scope({ legalEntityIds: ['le-1'], establishmentIds: ['mao'], workLocationIds: ['plant'] });
const interns = scope({ legalEntityIds: ['le-1'], kinds: ['intern'] });

const at = (place: { establishmentId?: string | null; workLocationId?: string | null; kind?: string } = {}) => ({
  legalEntityId: 'le-1', establishmentId: place.establishmentId ?? null, workLocationId: place.workLocationId ?? null, kind: place.kind ?? 'employee',
});

describe('covers', () => {
  it('reads an empty list as "any", and no kinds as employees only', () => {
    expect(covers(entity, at({ establishmentId: 'sp' }))).toBe(true);
    expect(covers(entity, at({ kind: 'intern' }))).toBe(false);
    expect(covers(interns, at({ kind: 'intern' }))).toBe(true);
    expect(covers(saoPaulo, at({ establishmentId: null }))).toBe(false);
    expect(covers(scope({ legalEntityIds: ['le-2'] }), at())).toBe(false);
  });
});

describe('resolve', () => {
  const candidates = [entity, saoPaulo, manaus, plant].map((item, index) => ({ id: String(index), scope: item, item: null }));

  it('lets the structure contained in all the others win', () => {
    expect(resolve(candidates, at({ establishmentId: 'mao', workLocationId: 'plant' }))).toMatchObject({ status: 'found', winner: { id: '3' } });
    expect(resolve(candidates, at({ establishmentId: 'mao', workLocationId: 'office' }))).toMatchObject({ status: 'found', winner: { id: '2' } });
    expect(resolve(candidates, at({ establishmentId: 'cwb' }))).toMatchObject({ status: 'found', winner: { id: '0' } });
    expect(resolve(candidates, at({ kind: 'officer' }))).toEqual({ status: 'none' });
  });

  it('is ambiguous when two scopes overlap without containment', () => {
    const employeesOfSaoPaulo = scope({ legalEntityIds: ['le-1'], establishmentIds: ['sp'] });
    const internsAndEmployees = scope({ legalEntityIds: ['le-1'], kinds: ['employee', 'intern'] });
    const office = scope({ legalEntityIds: ['le-1'], workLocationIds: ['office'] });
    expect(resolve([
      { id: 'a', scope: employeesOfSaoPaulo, item: null },
      { id: 'b', scope: office, item: null },
      { id: 'c', scope: internsAndEmployees, item: null },
    ], at({ establishmentId: 'sp', workLocationId: 'office' }))).toEqual({ status: 'ambiguous', between: ['a', 'b'] });
  });
});

describe('scope overlap without containment', () => {
  it('finds the pair that blocks publication, and none for nested or disjoint scopes', () => {
    expect(firstConflict([{ id: 'entity', scope: entity }, { id: 'sp', scope: saoPaulo }, { id: 'plant', scope: plant }])).toBeNull();
    expect(firstConflict([{ id: 'sp', scope: saoPaulo }, { id: 'mao', scope: manaus }])).toBeNull();
    expect(firstConflict([{ id: 'interns', scope: interns }, { id: 'entity', scope: entity }])).toBeNull();
    const office = scope({ legalEntityIds: ['le-1'], workLocationIds: ['office'] });
    expect(firstConflict([{ id: 'sp', scope: saoPaulo }, { id: 'office', scope: office }])).toEqual(['sp', 'office']);
  });

  it('separates overlap from containment', () => {
    expect(containedIn(plant, manaus)).toBe(true);
    expect(containedIn(manaus, plant)).toBe(false);
    expect(overlaps(saoPaulo, manaus)).toBe(false);
    expect(overlaps(entity, interns)).toBe(false);
    expect(overlaps(scope({ legalEntityIds: ['le-1', 'le-2'] }), scope({ legalEntityIds: ['le-2'], establishmentIds: ['x'] }))).toBe(true);
  });
});
