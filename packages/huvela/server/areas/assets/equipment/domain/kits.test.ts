import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { type KitDefinition, type KitFacts, NO_PREDICATES, matchKit, reconcile, resolveKits } from './kits';

const id = (text: string) => text as Id;

const FACTS: KitFacts = {
  legalEntityId: id('entity-1'),
  establishmentId: id('establishment-sp'),
  workLocationId: id('office-sp'),
  unitsInScope: [id('unit-technology'), id('unit-corporate'), id('unit-group')],
  jobId: id('job-developer'),
  arrangement: 'hybrid',
  relationshipKind: 'employee',
  workerCategory: '101',
};

const kit = (key: string, predicates: Partial<KitDefinition['predicates']>, lines: KitDefinition['lines']): KitDefinition => ({
  id: id(`kit-${key}`),
  name: key,
  predicates: { ...NO_PREDICATES, ...predicates },
  lines,
});

const typeLine = (line: string, assetTypeId: string, quantity: number) => ({ id: id(line), kind: 'asset_type' as const, assetTypeId: id(assetTypeId), quantity });

describe('matchKit', () => {
  it('matches a Kit without predicates and one whose every predicate holds', () => {
    expect(matchKit(NO_PREDICATES, FACTS)).toBe('match');
    expect(matchKit({ ...NO_PREDICATES, jobIds: [id('job-developer')], arrangements: ['hybrid', 'remote'] }, FACTS)).toBe('match');
  });

  it('matches a unit subtree through any unit above the relationship', () => {
    expect(matchKit({ ...NO_PREDICATES, unitIds: [id('unit-corporate')] }, FACTS)).toBe('match');
    expect(matchKit({ ...NO_PREDICATES, unitIds: [id('unit-production')] }, FACTS)).toBe('no_match');
  });

  it('refuses a Kit one of whose predicates fails, even when another is unknown', () => {
    expect(matchKit({ ...NO_PREDICATES, legalEntityIds: [id('entity-2')] }, FACTS)).toBe('no_match');
    expect(matchKit({ ...NO_PREDICATES, legalEntityIds: [id('entity-2')], jobIds: [id('job-developer')] }, { ...FACTS, jobId: 'unknown' })).toBe('no_match');
  });

  it('leaves a Kit unresolved when a fact it needs is unknown, and a missing Work Location never matches', () => {
    expect(matchKit({ ...NO_PREDICATES, jobIds: [id('job-developer')] }, { ...FACTS, jobId: 'unknown' })).toBe('unresolved');
    expect(matchKit({ ...NO_PREDICATES, unitIds: [id('unit-group')] }, { ...FACTS, unitsInScope: 'unknown' })).toBe('unresolved');
    expect(matchKit({ ...NO_PREDICATES, workLocationIds: [id('office-sp')] }, { ...FACTS, workLocationId: null })).toBe('no_match');
  });
});

describe('resolveKits', () => {
  it('adds every matching Kit, keeps the higher quantity of a repeated line and remembers where it came from', () => {
    const resolution = resolveKits([
      kit('everyone', {}, [typeLine('l1', 'badge', 1)]),
      kit('office', { workLocationIds: [id('office-sp')] }, [typeLine('l2', 'notebook', 1)]),
      kit('developers', { jobIds: [id('job-developer')] }, [typeLine('l3', 'notebook', 1), typeLine('l4', 'monitor', 2)]),
      kit('production', { unitIds: [id('unit-production')] }, [typeLine('l5', 'uniform', 3)]),
      kit('more-monitors', {}, [typeLine('l6', 'monitor', 1)]),
    ], FACTS, () => 0);
    expect(resolution.kits.map(item => [item.name, item.match])).toEqual([
      ['everyone', 'match'], ['office', 'match'], ['developers', 'match'], ['production', 'no_match'], ['more-monitors', 'match'],
    ]);
    expect(resolution.lines).toEqual([
      { kind: 'asset_type', assetTypeId: 'badge', quantity: 1, kitLineIds: ['l1'], kitIds: ['kit-everyone'], unresolved: false },
      { kind: 'asset_type', assetTypeId: 'notebook', quantity: 1, kitLineIds: ['l2', 'l3'], kitIds: ['kit-office', 'kit-developers'], unresolved: false },
      { kind: 'asset_type', assetTypeId: 'monitor', quantity: 2, kitLineIds: ['l4', 'l6'], kitIds: ['kit-developers', 'kit-more-monitors'], unresolved: false },
    ]);
  });

  it('proposes the lines of an unresolved Kit flagged, and a line any matching Kit also asks for unflagged', () => {
    const resolution = resolveKits([
      kit('developers', { jobIds: [id('job-developer')] }, [typeLine('l1', 'monitor', 1), typeLine('l2', 'notebook', 1)]),
      kit('everyone', {}, [typeLine('l3', 'notebook', 1)]),
    ], { ...FACTS, jobId: 'unknown' }, () => 0);
    expect(resolution.lines.map(line => [line.kind === 'asset_type' ? line.assetTypeId : null, line.unresolved])).toEqual([['monitor', true], ['notebook', false]]);
  });

  it('keeps the higher level of a Work Resource by the ranking it is given', () => {
    const rank = (_resource: Id, level: string) => ['read', 'write', 'admin'].indexOf(level);
    const resolution = resolveKits([
      kit('a', {}, [{ id: id('l1'), kind: 'work_resource', workResourceId: id('erp'), level: 'write' }]),
      kit('b', {}, [{ id: id('l2'), kind: 'work_resource', workResourceId: id('erp'), level: 'read' }]),
      kit('c', {}, [{ id: id('l3'), kind: 'work_resource', workResourceId: id('erp'), level: 'admin' }]),
    ], FACTS, rank);
    expect(resolution.lines).toEqual([
      { kind: 'work_resource', workResourceId: 'erp', level: 'admin', kitLineIds: ['l1', 'l2', 'l3'], kitIds: ['kit-a', 'kit-b', 'kit-c'], unresolved: false },
    ]);
  });
});

describe('reconcile', () => {
  const wanted = resolveKits([kit('office', {}, [typeLine('l1', 'notebook', 1), typeLine('l2', 'uniform', 3)])], FACTS, () => 0).lines;
  const held = [
    { custodyId: id('c-notebook'), assetTypeId: id('notebook'), quantity: 1 },
    { custodyId: id('c-badge'), assetTypeId: id('badge'), quantity: 1 },
    { custodyId: id('c-uniform'), assetTypeId: id('uniform'), quantity: 1 },
  ];

  it('keeps what the new Kits still ask for, returns the rest and adds what is short', () => {
    expect(reconcile(held, wanted, { newRelationship: false })).toEqual([
      { action: 'keep', assetTypeId: 'notebook', quantity: 1, custodyId: 'c-notebook' },
      { action: 'return', assetTypeId: 'badge', quantity: 1, custodyId: 'c-badge' },
      { action: 'keep', assetTypeId: 'uniform', quantity: 1, custodyId: 'c-uniform' },
      { action: 'add', assetTypeId: 'uniform', quantity: 2, custodyId: null },
    ]);
  });

  it('carries over what is kept when the move changes the relationship', () => {
    expect(reconcile(held, wanted, { newRelationship: true }).filter(item => item.custodyId !== null).map(item => item.action)).toEqual(['carry_over', 'return', 'carry_over']);
  });
});
