/**
 * The pure helpers of the `identity/persons` client group: the civil identity and identifier forms
 * (state from a row, payload from a state), the list's filter parameter and where a refusal lands.
 */
import { describe, expect, it } from 'vitest';
import { civilIdentityPayload, civilIdentityState, defaultScheme, identifierPayload, identifierState } from '../../app/areas/people/identity/persons/forms';
import { filtersParam, isKnown, placeFailure } from '../../app/areas/people/identity/persons/types';

describe('the civil identity form', () => {
  it('fills from the row in force and sends empty inputs as not given', () => {
    const state = civilIdentityState({
      rowId: 'r', from: '2024-01-01', to: null, kind: 'change', reason: null, recordedAt: '2024-01-01T00:00:00.000Z', supersededAt: null,
      legalName: 'Rafael Moreira Lins', socialName: 'Rafaela Moreira Lins', nationalities: ['BR'], parentNames: ['Ana Moreira'],
    });
    expect(state).toMatchObject({ legalName: 'Rafael Moreira Lins', socialName: 'Rafaela Moreira Lins', givenNames: '', parentOne: 'Ana Moreira', parentTwo: '' });
    expect(civilIdentityPayload({ ...state, givenNames: '  ', birthDate: '' })).toMatchObject({
      legalName: 'Rafael Moreira Lins', givenNames: null, birthDate: null, nationalities: ['BR'], parentNames: ['Ana Moreira'],
    });
    expect(civilIdentityState(null).legalName).toBe('');
  });
});

describe('the identifier form', () => {
  it('offers the primary scheme first and uppercases the issuing country', () => {
    expect(defaultScheme([{ code: 'rg', primary: false }, { code: 'cpf', primary: true }])).toBe('cpf');
    expect(defaultScheme([])).toBe('');
    expect(identifierPayload({ ...identifierState({ scheme: 'tax_id', issuingCountry: 'pt' }), value: ' 123 ' })).toEqual({
      scheme: 'tax_id', issuingCountry: 'PT', value: '123', validFrom: null, validTo: null, verified: false,
    });
  });
});

describe('list and failure helpers', () => {
  it('sends only the filters that have a value', () => {
    expect(filtersParam({})).toBeUndefined();
    expect(filtersParam({ 'a.b': '', 'c.d': 'x' })).toBe('{"c.d":"x"}');
  });

  it('puts a refusal on the form field it names, or in the strip', () => {
    expect(placeFailure(['values.legalName', 'legalName'], ['legalName'])).toEqual({ fields: ['legalName'], strip: false });
    expect(placeFailure(['packData.br.x'], ['legalName'])).toEqual({ fields: [], strip: true });
  });

  it('tells a known civil identity from an unknown one', () => {
    expect(isKnown({ state: 'unknown', knownFrom: null })).toBe(false);
  });
});
