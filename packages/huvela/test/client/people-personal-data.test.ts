/**
 * The pure helpers of the `identity/personal-data` client group: what the change form starts from
 * and sends per field group, and what a field group's card shows, now and as requested.
 */
import { describe, expect, it } from 'vitest';
import { labelsShown, linesOf, withProposed } from '../../app/areas/people/identity/personal-data/display';
import { initialState, payloadOf } from '../../app/areas/people/identity/personal-data/forms';
import type { PersonalData } from '../../app/areas/people/identity/personal-data/types';

const data: PersonalData = {
  personId: 'p1',
  on: '2026-11-14',
  groups: [],
  profile: { preferredName: null, pronouns: 'ela/dela', about: null, languages: [{ code: 'pt', level: 'native' }], links: [], hasPhoto: false, publication: { pronouns: true, birthday: false, personalPhone: false, about: false, languages: false, links: false } },
  contact: { personalEmail: 'ana@mail.example', personalPhone: '+55 00 90000-0001', otherPhone: null, since: '2024-01-02' },
  addresses: [{ type: 'residential', line1: 'Rua das Acácias Imaginárias, 10', line2: null, district: 'Centro', city: 'Curitiba', region: 'PR', postalCode: '80000-000', country: 'BR', since: '2024-01-02', next: null }],
  emergencyContacts: [{ position: 1, name: 'Marcos Costa', relation: 'sibling', phone: '+55 00 98000-0001', otherPhone: null }],
  immigration: [],
  civil: null,
  missingPackFields: [],
  requests: [],
};

const f = {
  t: (key: string, params?: Record<string, unknown>) => (params ? `${key}:${JSON.stringify(params)}` : key),
  date: (value: string) => value,
  country: (code: string) => code,
  code: (_kind: 'marital_status' | 'education', code: string) => code,
};

describe('the change form', () => {
  it('starts from the values in force and sends only the group\'s fields, blanks as null', () => {
    const phone = initialState('personal_phone', data);
    expect(phone.fields.personalPhone).toBe('+55 00 90000-0001');
    phone.fields.otherPhone = '  ';
    expect(payloadOf('personal_phone', phone)).toEqual({ personalPhone: '+55 00 90000-0001', otherPhone: null });
    const address = initialState('address', data);
    expect(payloadOf('address', address)).toMatchObject({ type: 'residential', city: 'Curitiba', line2: null, country: 'BR' });
  });

  it('sends the emergency contacts as a list, leaving out empty rows', () => {
    const state = initialState('emergency_contacts', data);
    state.contacts.push({ name: ' ', relation: 'other', phone: '' });
    expect(payloadOf('emergency_contacts', state)).toEqual({ contacts: [{ name: 'Marcos Costa', relation: 'sibling', phone: '+55 00 98000-0001' }] });
  });
});

describe('a field group\'s card', () => {
  it('shows the values in force, or that nothing is recorded', () => {
    expect(linesOf('personal_email', data, f)).toEqual([{ label: 'huvela.people.identity_personal_data.fields.personal_email', value: 'ana@mail.example' }]);
    expect(linesOf('immigration', data, f)).toEqual([{ label: 'huvela.people.identity_personal_data.groups.immigration.title', value: 'huvela.people.identity_personal_data.not_recorded' }]);
  });

  it('leaves a single line\'s label to screen readers, since the card\'s heading names it', () => {
    expect(labelsShown(linesOf('personal_email', data, f))).toBe(false);
    expect(labelsShown(linesOf('immigration', data, f))).toBe(false);
    expect(labelsShown([{ label: 'a', value: '1' }, { label: 'b', value: '2' }])).toBe(true);
  });

  it('shows a request\'s values laid over the data in force', () => {
    const proposed = withProposed('address', data, { type: 'residential', line1: 'Travessa das Palmeiras Sonhadas, 3', city: 'Porto Alegre', country: 'BR' }, '2026-12-01');
    expect(linesOf('address', proposed, f)[0]!.value).toContain('Porto Alegre');
    expect(linesOf('address', data, f)[0]!.value).toContain('Curitiba');
  });
});
