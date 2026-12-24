import { describe, expect, it } from 'vitest';
import type { Id } from '../../../../kernel/ids';
import { LocalDate } from '../../../../kernel/time';
import {
  CARD_FIELDS, CARD_RELATIONSHIP_FIELDS, DIRECTORY_KINDS, type DirectoryKind, type ListingFacts, PUBLISHED_FIELDS, directoryCard, listedKinds, listingState,
  matches, periodsOverlap, publishedFields, restrictionInForce, restrictionState, scopeOf, searchWords,
} from './listing';

const day = (text: string) => LocalDate.parse(text);
const id = (name: string) => name as Id;
const ON = day('2026-11-14');
const EVERY_KIND = listedKinds({ external_worker: true, contractor: true });

const facts = (extra: Partial<ListingFacts> = {}): ListingFacts => ({
  kind: 'employee',
  recordState: 'confirmed',
  start: day('2024-01-02'),
  end: null,
  legalEntityId: id('entity-a'),
  ...extra,
});

describe('who the Directory lists on a date', () => {
  it.each([
    ['a pre-hire (starts tomorrow)', facts({ start: day('2026-11-15') }), 'pre_hire'],
    ['someone who starts today', facts({ start: ON }), 'listed'],
    ['an active employee', facts(), 'listed'],
    ['someone on their last day', facts({ end: ON }), 'listed'],
    ['the day after the last day', facts({ end: day('2026-11-13') }), 'ended'],
    ['a cancelled relationship', facts({ recordState: 'cancelled' }), 'not_confirmed'],
    ['a draft', facts({ recordState: 'draft' }), 'not_confirmed'],
  ] as const)('%s', (_name, input, expected) => {
    expect(listingState(input, ON, EVERY_KIND, null)).toBe(expected);
  });

  it('lists employees, interns and officers always; external workers by default; contractors only when chosen', () => {
    const byDefault = listedKinds({});
    const state = (kind: DirectoryKind, kinds: readonly DirectoryKind[]) => listingState(facts({ kind }), ON, kinds, null);
    expect(['employee', 'intern', 'officer', 'external_worker'].map(kind => state(kind as DirectoryKind, byDefault))).toEqual(['listed', 'listed', 'listed', 'listed']);
    expect(state('contractor', byDefault)).toBe('kind_not_listed');
    expect(state('contractor', listedKinds({ contractor: true }))).toBe('listed');
    expect(state('external_worker', listedKinds({ external_worker: false }))).toBe('kind_not_listed');
    expect(listedKinds({ external_worker: false, contractor: false })).toEqual(['employee', 'intern', 'officer']);
  });

  it('scopes by Organization (everyone) or by the Legal Entities of the viewer\'s own listed relationships', () => {
    expect(scopeOf('organization', [], ON)).toBeNull();
    const own = [facts({ legalEntityId: id('entity-a') }), facts({ legalEntityId: id('entity-b'), end: day('2025-12-31') })];
    const scope = scopeOf('legal_entity', own, ON);
    expect([...scope!]).toEqual(['entity-a']);
    expect(listingState(facts({ legalEntityId: id('entity-a') }), ON, EVERY_KIND, scope)).toBe('listed');
    expect(listingState(facts({ legalEntityId: id('entity-b') }), ON, EVERY_KIND, scope)).toBe('outside_scope');
    expect(scopeOf('legal_entity', [], ON)!.size).toBe(0);
  });
});

describe('Visibility Restriction periods', () => {
  const period = { validFrom: day('2026-11-01'), validTo: day('2026-11-30'), liftedOn: null };

  it('is in force from its first day to its last day, until the day it is lifted', () => {
    expect(restrictionInForce(period, day('2026-10-31'))).toBe(false);
    expect(restrictionInForce(period, day('2026-11-01'))).toBe(true);
    expect(restrictionInForce(period, day('2026-11-30'))).toBe(true);
    expect(restrictionInForce(period, day('2026-12-01'))).toBe(false);
    const lifted = { ...period, liftedOn: day('2026-11-14') };
    expect(restrictionInForce(lifted, day('2026-11-13'))).toBe(true);
    expect(restrictionInForce(lifted, day('2026-11-14'))).toBe(false);
    expect(restrictionInForce({ ...period, validTo: null }, day('2030-01-01'))).toBe(true);
  });

  it('names its state for the screens', () => {
    expect(restrictionState(period, day('2026-10-31'))).toBe('scheduled');
    expect(restrictionState(period, ON)).toBe('in_force');
    expect(restrictionState(period, day('2026-12-01'))).toBe('ended');
    expect(restrictionState({ ...period, liftedOn: ON }, ON)).toBe('lifted');
    expect(restrictionState({ ...period, liftedOn: period.validFrom }, day('2026-10-31'))).toBe('lifted');
    expect(restrictionState({ ...period, liftedOn: day('2026-11-20') }, ON)).toBe('in_force');
  });

  it('refuses two periods that share a day; a period lifted before it starts overlaps nothing', () => {
    expect(periodsOverlap(period, { validFrom: day('2026-11-30'), validTo: null, liftedOn: null })).toBe(true);
    expect(periodsOverlap(period, { validFrom: day('2026-12-01'), validTo: null, liftedOn: null })).toBe(false);
    expect(periodsOverlap({ ...period, liftedOn: day('2026-11-10') }, { validFrom: day('2026-11-10'), validTo: null, liftedOn: null })).toBe(false);
    expect(periodsOverlap({ ...period, liftedOn: day('2026-11-01') }, period)).toBe(false);
    expect(periodsOverlap({ validFrom: day('2026-01-01'), validTo: null, liftedOn: null }, period)).toBe(true);
  });
});

describe('the card', () => {
  const relationship = {
    relationshipId: id('relationship-1'),
    kind: 'intern' as const,
    legalEntityName: 'Taruvel Indústria',
    jobTitle: 'Estagiária de Qualidade',
    unitId: id('unit-1'),
    unitName: 'Qualidade',
    manager: { kind: 'restricted' as const },
    workEmail: 'ana@example.test',
    workPhone: null,
    workCity: 'Campinas',
    externalPartyName: null,
  };

  it('holds only the allow-listed fields, whatever the facts and the published source carry', () => {
    const card = directoryCard({
      personId: id('person-1'),
      name: 'Ana',
      initials: 'AS',
      relationships: [{ ...relationship, birthDate: '1990-01-01', legalName: 'Ana Civil' } as typeof relationship],
      published: { pronouns: 'ela/dela', birthday: { month: 5, day: 3, year: 1990 }, address: 'Rua X', photoUrl: 'https://example.test/p.png', links: [{ label: 'x', url: 'javascript:alert(1)' }] },
    });
    expect(Object.keys(card).sort()).toEqual([...CARD_FIELDS].sort());
    expect(Object.keys(card.relationships[0]!).sort()).toEqual([...CARD_RELATIONSHIP_FIELDS].sort());
    expect(Object.keys(card.published).every(key => (PUBLISHED_FIELDS as readonly string[]).includes(key))).toBe(true);
    expect(card.published).toEqual({ pronouns: 'ela/dela', birthday: { month: 5, day: 3 }, photoUrl: 'https://example.test/p.png' });
    expect(card.relationships[0]).toMatchObject({ badge: 'intern', manager: { kind: 'restricted' } });
    expect(JSON.stringify(card)).not.toMatch(/1990|Civil|Rua X|javascript/);
  });

  it('badges every kind but employee', () => {
    const badges = DIRECTORY_KINDS.map(kind => directoryCard({ personId: id('p'), name: 'A', initials: 'A', relationships: [{ ...relationship, kind }], published: null }).relationships[0]!.badge);
    expect(badges).toEqual([null, 'intern', 'officer', 'contractor', 'external_worker']);
  });
});

describe('search', () => {
  it('folds case and accents and needs every word', () => {
    expect(searchWords('  João  QUALIDADE ')).toEqual(['joao', 'qualidade']);
    expect(matches(searchWords('joao quali'), ['João Prates', 'Analista de Qualidade'])).toBe(true);
    expect(matches(searchWords('joao vendas'), ['João Prates', 'Analista de Qualidade'])).toBe(false);
    expect(matches([], [null])).toBe(true);
  });
});

describe('published fields', () => {
  it('keeps nothing from an empty source', () => {
    expect(publishedFields(null)).toEqual({});
    expect(publishedFields({ birthday: { month: 13, day: 1 }, about: '  ' })).toEqual({});
  });
});
