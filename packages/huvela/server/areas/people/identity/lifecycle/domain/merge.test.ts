import { describe, expect, it } from 'vitest';
import { type MergeIdentifier, type MergeSide, identifiersToMove, mergeRefusals } from './merge';

const cpf = (id: string, value: string): MergeIdentifier => ({ id, scheme: 'cpf', issuingCountry: 'BR', value, unique: true });
const passport = (id: string, value: string): MergeIdentifier => ({ id, scheme: 'passport', issuingCountry: 'PT', value, unique: false });
const side = (personId: string, more: Partial<MergeSide> = {}): MergeSide => ({ personId, mergedIntoId: null, linked: false, identifiers: [], ...more });

describe('the preconditions of a merge', () => {
  it('lets two records of one human merge: the same unique value, or one side without it', () => {
    expect(mergeRefusals(side('a', { identifiers: [cpf('1', '52998224725')] }), side('b', { identifiers: [cpf('2', '52998224725')] }))).toEqual([]);
    expect(mergeRefusals(side('a', { identifiers: [cpf('1', '52998224725')] }), side('b'))).toEqual([]);
    expect(mergeRefusals(side('a', { linked: true }), side('b'))).toEqual([]);
  });

  it('refuses two values of one unique scheme, naming the scheme and never the values', () => {
    const refusals = mergeRefusals(side('a', { identifiers: [cpf('1', '52998224725')] }), side('b', { identifiers: [cpf('2', '11144477735')] }));
    expect(refusals).toEqual([{ rule: 'identifier_conflict', schemes: ['cpf:BR'] }]);
    expect(JSON.stringify(refusals)).not.toContain('111444');
  });

  it('lets two values of a scheme that is not unique stand side by side', () => {
    expect(mergeRefusals(side('a', { identifiers: [passport('1', 'P1')] }), side('b', { identifiers: [passport('2', 'P2')] }))).toEqual([]);
  });

  it('refuses two Host User links, a merged Person and a Person with itself', () => {
    expect(mergeRefusals(side('a', { linked: true }), side('b', { linked: true }))).toEqual([{ rule: 'both_linked' }]);
    expect(mergeRefusals(side('a'), side('b', { mergedIntoId: 'c' }))).toEqual([{ rule: 'already_merged' }]);
    expect(mergeRefusals(side('a'), side('a'))).toEqual([{ rule: 'same_person' }]);
    expect(mergeRefusals(side('a', { linked: true, mergedIntoId: 'z', identifiers: [cpf('1', 'x')] }), side('b', { linked: true, identifiers: [cpf('2', 'y')] }))
      .map(item => item.rule)).toEqual(['already_merged', 'identifier_conflict', 'both_linked']);
  });
});

describe('the Identifiers a merge moves', () => {
  it('moves what the survivor lacks and leaves the duplicates on the tombstone', () => {
    expect(identifiersToMove([cpf('1', 'x')], [cpf('2', 'x'), passport('3', 'P3')])).toEqual(['3']);
    expect(identifiersToMove([], [cpf('2', 'x')])).toEqual(['2']);
  });
});
