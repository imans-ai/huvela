import { describe, expect, it } from 'vitest';
import { type AudienceDefinition, byPerson, canonicalDefinition, definitionText, evaluatePerson, relationshipIsMember } from '../../../server/kernel/audience/domain/definition';
import { type Id, newId } from '../../../server/kernel/ids';
import { type RelationshipFacts, UNKNOWN, relationshipMatches } from '../../../server/kernel/people-port';
import { LocalDate } from '../../../server/kernel/time';

const ON = LocalDate.parse('2026-11-14');
const MANAUS = newId();
const SAO_PAULO = newId();
const INDUSTRIA = newId();

function facts(input: Partial<RelationshipFacts> & { personId: Id }): RelationshipFacts {
  return {
    relationshipId: newId(),
    on: ON,
    legalEntityId: INDUSTRIA,
    kind: 'employee',
    start: LocalDate.parse('2020-01-02'),
    end: null,
    serviceFrom: LocalDate.parse('2020-01-02'),
    establishmentId: MANAUS,
    workLocationId: null,
    arrangement: 'on_site',
    unitId: newId(),
    unitLine: [],
    jobId: null,
    workerCategory: '101',
    managesPeople: false,
    ...input,
  };
}

const definition = (input: Partial<AudienceDefinition>): AudienceDefinition => ({
  groups: [],
  persons: [],
  exclusions: { groups: [], persons: [] },
  ...input,
});

const evaluate = (audience: AudienceDefinition, personId: Id, rows: readonly RelationshipFacts[]) =>
  evaluatePerson(audience, { personId, facts: rows }, ON, relationshipMatches);

describe('an Audience for one Person on a date', () => {
  it('matches when any group holds for one relationship, and names the group and its criteria', () => {
    const person = newId();
    const row = facts({ personId: person, managesPeople: true });
    const audience = definition({
      groups: [[{ kind: 'establishment', values: [SAO_PAULO] }], [{ kind: 'establishment', values: [MANAUS] }, { kind: 'manages_people' }]],
    });
    const verdict = evaluate(audience, person, [row]);
    expect(verdict).toMatchObject({ matches: true, listed: false, excluded: [], through: [row.relationshipId] });
    expect(verdict.included).toEqual([{ relationshipId: row.relationshipId, group: 1, criteria: audience.groups[1] }]);
  });

  it('holds every criterion of a group for the same relationship, never across two', () => {
    const person = newId();
    const plant = facts({ personId: person, establishmentId: MANAUS, managesPeople: false });
    const office = facts({ personId: person, establishmentId: SAO_PAULO, managesPeople: true });
    const audience = definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }, { kind: 'manages_people' }]] });
    expect(evaluate(audience, person, [plant, office]).matches).toBe(false);

    const either = definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }], [{ kind: 'manages_people' }]] });
    const verdict = evaluate(either, person, [plant, office]);
    expect(verdict.matches).toBe(true);
    expect(verdict.through.sort()).toEqual([plant.relationshipId, office.relationshipId].sort());
    expect(relationshipIsMember(verdict, plant.relationshipId)).toBe(true);
  });

  it('counts a person with two relationships once, through the one that matches', () => {
    const person = newId();
    const plant = facts({ personId: person, establishmentId: MANAUS });
    const office = facts({ personId: person, establishmentId: SAO_PAULO });
    const verdict = evaluate(definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }]] }), person, [plant, office]);
    expect(verdict.through).toEqual([plant.relationshipId]);
    expect(relationshipIsMember(verdict, office.relationshipId)).toBe(false);
  });

  it('never matches an unknown fact, neither to include nor to exclude', () => {
    const person = newId();
    const imported = facts({ personId: person, establishmentId: UNKNOWN, workerCategory: UNKNOWN });
    expect(evaluate(definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }]] }), person, [imported]).matches).toBe(false);
    const everyone = definition({ groups: [[]], exclusions: { groups: [[{ kind: 'worker_category', values: ['901'] }]], persons: [] } });
    expect(evaluate(everyone, person, [imported]).matches).toBe(true);
  });

  it('adds listed Persons while they hold a relationship in force, and leaves out one who holds none', () => {
    const person = newId();
    const row = facts({ personId: person, establishmentId: SAO_PAULO });
    const audience = definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }]], persons: [person] });
    expect(evaluate(audience, person, [row])).toMatchObject({ matches: true, listed: true, included: [], through: [row.relationshipId] });
    expect(evaluate(audience, person, [])).toMatchObject({ matches: false, listed: false, inForce: false });
  });

  it('lets exclusions win, by Person and by a group matching any relationship of the Person', () => {
    const person = newId();
    const plant = facts({ personId: person, establishmentId: MANAUS });
    const intern = facts({ personId: person, establishmentId: SAO_PAULO, kind: 'intern' });
    const byName = definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }]], persons: [person], exclusions: { groups: [], persons: [person] } });
    expect(evaluate(byName, person, [plant])).toMatchObject({ matches: false, listed: true, excluded: [{ by: 'person' }], through: [] });

    const interns = definition({ groups: [[{ kind: 'establishment', values: [MANAUS] }]], exclusions: { groups: [[{ kind: 'relationship_kind', values: ['intern'] }]], persons: [] } });
    const verdict = evaluate(interns, person, [plant, intern]);
    expect(verdict.matches).toBe(false);
    expect(verdict.excluded).toEqual([{ by: 'group', relationshipId: intern.relationshipId, group: 0, criteria: [{ kind: 'relationship_kind', values: ['intern'] }] }]);
    expect(evaluate(interns, person, [plant]).matches).toBe(true);
  });

  it('reads an empty group as every relationship in force', () => {
    const person = newId();
    expect(evaluate(definition({ groups: [[]] }), person, [facts({ personId: person })]).matches).toBe(true);
    expect(evaluate(definition({ groups: [[]] }), person, []).matches).toBe(false);
  });

  it('groups facts by Person', () => {
    const [a, b] = [newId(), newId()];
    const rows = [facts({ personId: a }), facts({ personId: b }), facts({ personId: a })];
    expect([...byPerson(rows).entries()].map(([id, list]) => [id, list.length])).toEqual([[a, 2], [b, 1]]);
  });
});

describe('the canonical form of a definition', () => {
  it('sorts Persons and values, drops repeats and keeps the groups in order, so the hash text is stable', () => {
    const [a, b] = [newId(), newId()].sort();
    const first = definition({ groups: [[{ kind: 'establishment', values: [SAO_PAULO, MANAUS, MANAUS] }], [{ kind: 'manages_people' }]], persons: [b!, a!, a!] });
    const second = definition({ groups: [[{ kind: 'establishment', values: [MANAUS, SAO_PAULO] }], [{ kind: 'manages_people' }]], persons: [a!, b!] });
    expect(canonicalDefinition(first).persons).toEqual([a, b]);
    expect(definitionText(first)).toBe(definitionText(second));
    const reordered = definition({ groups: [[{ kind: 'manages_people' }], [{ kind: 'establishment', values: [MANAUS, SAO_PAULO] }]], persons: [a!, b!] });
    expect(definitionText(reordered)).not.toBe(definitionText(second));
  });
});
