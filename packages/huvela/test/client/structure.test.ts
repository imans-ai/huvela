/**
 * The pure rules of the structure screens: pickers that hide themselves while there is one choice,
 * form states turned into route input, and where a server refusal lands in a form.
 */
import { describe, expect, it } from 'vitest';
import {
  type StructureChoices, addressInput, choiceOptions, emptyAddress, establishmentChange, establishmentInput, establishmentSchema,
  establishmentState, firstRunInput, firstRunState, legalEntityInput, legalEntityState, pickerState, placeFailure, workLocationInput,
  workLocationState,
} from '../../app/kernel/structure/forms';

const choices: StructureChoices = {
  legalEntities: [{ id: 'le-1', name: 'Alfa', country: 'BR' }, { id: 'le-2', name: 'Beta', country: 'PT' }],
  establishments: [
    { id: 'es-1', legalEntityId: 'le-1', name: 'Sede', headOffice: true },
    { id: 'es-2', legalEntityId: 'le-1', name: 'Fábrica', headOffice: false },
    { id: 'es-3', legalEntityId: 'le-2', name: 'Lisboa', headOffice: true },
  ],
  workLocations: [
    { id: 'wl-1', establishmentId: 'es-2', name: 'Chão de fábrica', kind: 'plant' },
    { id: 'wl-2', establishmentId: null, name: 'Remoto', kind: 'remote' },
  ],
};

describe('pickers', () => {
  it('hide themselves and hold the only choice while there is one', () => {
    const lisbon = choiceOptions(choices, 'establishment', { legalEntityId: 'le-2' });
    expect(pickerState(lisbon, null)).toEqual({ visible: false, value: 'es-3' });
    expect(pickerState([], 'x')).toEqual({ visible: false, value: null });
  });

  it('show themselves with several choices and drop a value that is no longer one', () => {
    const alfa = choiceOptions(choices, 'establishment', { legalEntityId: 'le-1' });
    expect(alfa.map(option => option.label)).toEqual(['Sede', 'Fábrica']);
    expect(pickerState(alfa, 'es-2')).toEqual({ visible: true, value: 'es-2' });
    expect(pickerState(alfa, 'es-3')).toEqual({ visible: true, value: null });
  });

  it('offer an Establishment\'s Work Locations and those of no Establishment', () => {
    expect(choiceOptions(choices, 'work_location', { establishmentId: 'es-1' }).map(option => option.value)).toEqual(['wl-2']);
    expect(choiceOptions(choices, 'work_location', { establishmentId: 'es-2' }).map(option => option.value)).toEqual(['wl-1', 'wl-2']);
  });
});

describe('form input', () => {
  it('sends a Legal Entity with empty fields as null, and without its country on a change', () => {
    const state = { ...legalEntityState(null, { timeZone: 'America/Sao_Paulo' }), country: 'br', taxId: ' 12.345 ', legalName: 'Alfa ', currency: 'brl' };
    expect(legalEntityInput(state, false)).toEqual({
      country: 'BR', taxIdKind: null, taxId: '12.345', legalName: 'Alfa', tradeName: null, currency: 'BRL', timeZone: 'America/Sao_Paulo',
    });
    expect(legalEntityInput(state, true)).not.toHaveProperty('country');
  });

  it('sends an address only when something was typed, and the form refuses one without street or city', () => {
    expect(addressInput(emptyAddress())).toBeNull();
    expect(addressInput({ ...emptyAddress(), street: 'Rua A', city: 'Manaus' })).toEqual({
      street: 'Rua A', number: null, complement: null, district: null, city: 'Manaus', postalCode: null,
    });
    const state = { ...establishmentState(), legalEntityId: 'le-1', registrationNumber: '1', name: 'Sede', address: { ...emptyAddress(), number: '10' } };
    const issues = establishmentSchema.safeParse(state).error?.issues.map(issue => issue.path.join('.'));
    expect(issues).toEqual(['address.street', 'address.city']);
  });

  it('sends an Establishment with its opening day on a create and its effective date on a change', () => {
    const state = { ...establishmentState(), legalEntityId: 'le-1', registrationNumber: '123', name: 'Sede', date: '2026-01-01' };
    expect(establishmentInput(state)).toMatchObject({ legalEntityId: 'le-1', openedOn: '2026-01-01', timeZone: null, address: null });
    expect(establishmentChange(state)).toMatchObject({ from: '2026-01-01', headOffice: false, name: 'Sede' });
  });

  it('sends a Work Location of no Establishment when none is chosen', () => {
    expect(workLocationInput({ ...workLocationState(), kind: 'remote', name: 'Remoto' })).toEqual({
      establishmentId: null, kind: 'remote', name: 'Remoto', address: null, country: null, subdivision: null, municipalityCode: null, timeZone: null,
    });
  });

  it('sends the first run\'s company and head office together', () => {
    const state = { ...firstRunState({ timeZone: 'Europe/Lisbon' }), country: 'pt', taxId: '500000000', legalName: 'Alfa Europa', currency: 'eur' };
    expect(firstRunInput(state)).toMatchObject({ country: 'PT', currency: 'EUR', establishment: { name: null, registrationNumber: null, address: null } });
  });
});

describe('a refusal from the server', () => {
  it('lands on the fields it names, or on the strip when the form has none of them', () => {
    expect(placeFailure(['taxId'], ['taxId', 'legalName'])).toEqual({ fields: ['taxId'], strip: false });
    expect(placeFailure(['address.street'], ['name', 'address'])).toEqual({ fields: ['address.street'], strip: false });
    expect(placeFailure([], ['name'])).toEqual({ fields: [], strip: true });
    expect(placeFailure(['packData'], ['name'])).toEqual({ fields: [], strip: true });
  });
});
