import { describe, expect, it } from 'vitest';
import { LocalDate } from '../../kernel/time';
import { story } from '../story';
import { isValidCnpj, isValidCpf, isValidNif } from './numbers';
import { anchorWithin, bindStory, dateFrom } from './story';

const anchor = LocalDate.parse('2026-11-14');
const bound = bindStory(story, { organizationId: 'org-demo-a', anchor });

const allKeys = [
  story.group.key,
  ...[story.legalEntities, story.establishments, story.workLocations, story.units, story.jobs, story.costCentres, story.externalParties,
    story.persons, story.relationships, story.absences, story.actingAppointments, story.movements, story.dottedLines].flat().map(item => item.key),
];

describe('the demo story as written', () => {
  it('gives every record a unique, prefixed key', () => {
    expect(new Set(allKeys).size).toBe(allKeys.length);
    for (const key of allKeys) expect(key).toMatch(/^[a-z-]+:[a-z0-9-]+$/);
  });

  it('refers only to records it declares', () => {
    const keys = new Set(allKeys);
    const references = [
      ...story.establishments.map(item => item.legalEntity),
      ...story.workLocations.map(item => item.establishment),
      ...story.units.flatMap(item => [item.parent, item.head]),
      ...story.costCentres.map(item => item.legalEntity),
      ...story.relationships.flatMap(item => [
        item.person, item.legalEntity, item.job, item.function, item.unit, item.establishment, item.workLocation, item.manager,
        item.contractCoordinator, item.externalParty, item.transferredFrom, ...item.costAllocation.map(share => share.costCentre),
      ]),
      ...story.absences.map(item => item.relationship),
      ...story.actingAppointments.flatMap(item => [item.unit, item.relationship]),
      ...story.movements.flatMap(item => [item.relationship, item.approver, ...Object.values(item.to)]),
      ...story.dottedLines.flatMap(item => [item.relationship, item.to]),
      ...story.personas.map(item => item.relationship),
      ...Object.values(story.cases).flat(),
    ].filter((key): key is string => key !== null);
    for (const key of references) expect(keys.has(key), key).toBe(true);
  });

  it('places each relationship in its Legal Entity, with cost shares adding up to one', () => {
    const establishments = new Map(story.establishments.map(item => [item.key, item]));
    const workLocations = new Map(story.workLocations.map(item => [item.key, item]));
    const costCentres = new Map(story.costCentres.map(item => [item.key, item]));
    for (const relationship of story.relationships) {
      expect(establishments.get(relationship.establishment)!.legalEntity, relationship.key).toBe(relationship.legalEntity);
      if (relationship.workLocation) expect(workLocations.get(relationship.workLocation)!.establishment).toBe(relationship.establishment);
      const shares = relationship.costAllocation.reduce((sum, share) => sum + Number(share.share) * 10, 0);
      expect(shares, relationship.key).toBe(10);
      for (const share of relationship.costAllocation) expect(costCentres.get(share.costCentre)!.legalEntity).toBe(relationship.legalEntity);
    }
  });

  it('has the expected cast', () => {
    expect(story.legalEntities.map(item => [item.country, item.pack, item.currency])).toEqual([['BR', 'br', 'BRL'], ['BR', 'br', 'BRL'], ['PT', 'generic', 'EUR']]);
    expect(new Set(story.establishments.map(item => item.timeZone))).toEqual(new Set(['America/Sao_Paulo', 'America/Manaus', 'Europe/Lisbon']));
    expect(story.relationships.length).toBeGreaterThanOrEqual(55);
    expect(story.relationships.length).toBeLessThanOrEqual(80);
    const kinds = new Set(story.relationships.map(item => item.kind));
    expect(kinds).toEqual(new Set(['employee', 'intern', 'officer', 'contractor', 'external_worker']));
    expect(story.personas.map(item => item.key)).toEqual(['administrator', 'hr_generalist', 'payroll_analyst', 'payroll_approver', 'manager', 'employee']);
    expect(story.unlinkedPersonas.map(item => item.key)).toEqual(['processor']);
    expect(story.jobs.filter(job => !job.usableAsFunction)).toHaveLength(16);
    expect(story.units.find(unit => unit.key === story.cases.vacantHeadship)!.head).toBeNull();
  });

  it('plays each persona with a different person, none of them a named case', () => {
    const personOf = new Map(story.relationships.map(item => [item.key, item.person]));
    const players = story.personas.map(item => personOf.get(item.relationship));
    expect(new Set(players).size).toBe(players.length);
    const cases = new Set(Object.values(story.cases).flat().map(key => personOf.get(key) ?? key));
    // Only the payroll analyst also plays a case: the cost split.
    expect(players.filter(person => person !== undefined && cases.has(person))).toEqual(['person:larissa-dias']);
  });

  it('has a payroll approver on the HR side who is not the payroll analyst', () => {
    const approver = story.relationships.find(item => item.key === story.personas.find(persona => persona.key === 'payroll_approver')!.relationship)!;
    const analyst = story.relationships.find(item => item.key === story.personas.find(persona => persona.key === 'payroll_analyst')!.relationship)!;
    expect(approver).toMatchObject({ unit: analyst.unit, legalEntity: analyst.legalEntity, kind: 'employee', end: null });
    expect(approver.person).not.toBe(analyst.person);
  });

  it('has a persona who is nobody in the cast, with fictional contact data', () => {
    const names = new Set(story.persons.map(person => `${person.civilName.given} ${person.civilName.family}`));
    for (const persona of story.unlinkedPersonas) {
      expect(persona.email).toMatch(/^[a-z.]+@[a-z-]+\.example$/);
      expect(names.has(persona.name), persona.name).toBe(false);
      expect(story.persons.some(person => person.key.endsWith(persona.key))).toBe(false);
    }
  });

  it('plays each named case with a different person', () => {
    const personOf = new Map(story.relationships.map(item => [item.key, item.person]));
    const movementOwner = new Map(story.movements.map(item => [item.key, personOf.get(item.relationship)!]));
    const acting = new Map(story.actingAppointments.map(item => [item.key, personOf.get(item.relationship)!]));
    // The people on leave overlap other cases on purpose; the vacant headship is a unit, not a person.
    const cases = Object.entries(story.cases).filter(([name]) => name !== 'onLeave' && name !== 'vacantHeadship');
    const players = cases.map(([name, keys]) => {
      const people = [keys].flat().map(key => personOf.get(key) ?? movementOwner.get(key) ?? acting.get(key) ?? key);
      return [name, new Set(people)] as const;
    });
    const seen = new Map<string, string>();
    for (const [name, people] of players) {
      for (const person of people) {
        expect(seen.get(person), `${person} plays ${seen.get(person)} and ${name}`).toBeUndefined();
        seen.set(person, name);
      }
    }
    expect(story.cases.onLeave.length).toBeGreaterThanOrEqual(2);
  });

  it('uses only fictional contact data and valid identifiers', () => {
    for (const person of story.persons) {
      expect(person.personalEmail).toMatch(/@mail\.example$/);
      expect(person.personalPhone).toMatch(/^\+55 00 |^\+351 000 /);
      for (const identifier of person.identifiers) {
        const valid = identifier.scheme === 'cpf' ? isValidCpf(identifier.value) : isValidNif(identifier.value);
        expect(valid, `${person.key} ${identifier.scheme}`).toBe(true);
      }
    }
    const workEmails = story.relationships.map(item => item.workEmail);
    expect(new Set(workEmails).size).toBe(workEmails.length);
    for (const email of workEmails) expect(email).toMatch(/^[a-z.]+@taruvel\.example$/);
    for (const holder of [...story.legalEntities, ...story.establishments, ...story.externalParties]) {
      const valid = holder.taxId.scheme === 'cnpj' ? isValidCnpj(holder.taxId.value) : isValidNif(holder.taxId.value);
      expect(valid, holder.key).toBe(true);
    }
    expect(story.externalParties.some(party => /[A-Z]/.test(party.taxId.value))).toBe(true);
    const cpfs = story.persons.flatMap(person => person.identifiers.filter(item => item.scheme === 'cpf').map(item => item.value));
    expect(new Set(cpfs).size).toBe(cpfs.length);
  });

  it('gives Brazilian establishments of one Legal Entity the same CNPJ root', () => {
    const industria = story.establishments.filter(item => item.legalEntity === 'legal-entity:taruvel-industria').map(item => item.taxId.value);
    expect(industria.map(value => value.slice(0, 8))).toEqual([industria[0]!.slice(0, 8), industria[0]!.slice(0, 8)]);
    expect(industria.map(value => value.slice(8, 12))).toEqual(['0001', '0002']);
  });
});

describe('the newcomers', () => {
  const relationshipOf = (key: string) => story.relationships.find(item => item.key === key)!;
  const personOf = (key: string) => story.persons.find(item => item.key === relationshipOf(key).person)!;
  const when = (key: string) => bound.relationship(key);

  it('has a developer starting in three days who works remotely', () => {
    const developer = when(story.cases.preHire);
    expect(developer).toMatchObject({ jobId: bound.id('job:software-developer'), workLocationId: null, draft: false });
    expect(developer.start).toBe(bound.date({ days: 3 }));
  });

  it('has a production operator for Manaus starting in 9 days, still a draft', () => {
    const operator = when(story.cases.preHireOperator);
    expect(operator).toMatchObject({ establishmentId: bound.id('establishment:manaus'), unitId: bound.id('unit:production'), draft: true });
    expect(operator.start).toBe(bound.date({ days: 9 }));
  });

  it('has an analyst for Lisbon on the generic pack starting in 35 days, still a draft', () => {
    const analyst = when(story.cases.preHireAnalyst);
    const entity = story.legalEntities.find(item => item.key === relationshipOf(story.cases.preHireAnalyst).legalEntity)!;
    expect(entity.pack).toBe('generic');
    expect(analyst).toMatchObject({ establishmentId: bound.id('establishment:lisboa'), draft: true });
    expect(analyst.start).toBe(bound.date({ days: 35 }));
    expect(personOf(story.cases.preHireAnalyst).identifiers.map(item => item.scheme)).toContain('nif');
  });

  it('has a confirmed intern starting in five days with a school and a fixed term', () => {
    const intern = when(story.cases.preHireIntern);
    expect(intern).toMatchObject({ kind: 'intern', endReason: 'end_of_term', externalPartyId: bound.id('external-party:instituto-aramiri'), draft: false });
    expect(intern.start).toBe(bound.date({ days: 5 }));
    expect(LocalDate.compare(intern.end!, intern.start)).toBeGreaterThan(0);
  });

  it('has a recent hire in the first 45 days of a 45 + 45 day trial contract', () => {
    const hire = when(story.cases.recentHireOnTrial);
    expect(hire).toMatchObject({ draft: false, contractHint: 'trial', endReason: 'end_of_term' });
    expect(hire.start).toBe(bound.date({ days: -35 }));
    expect(LocalDate.daysBetween(hire.start, hire.end!) + 1).toBe(45);
    expect(LocalDate.compare(hire.end!, anchor)).toBeGreaterThan(0);
  });

  it('has an employee in Curitiba for the undisclosed case', () => {
    const employee = when(story.cases.undisclosedDismissal);
    expect(employee).toMatchObject({ establishmentId: bound.id('establishment:curitiba'), kind: 'employee', end: null, draft: false });
    expect(LocalDate.compare(employee.start, bound.date({ years: -1 }))).toBeLessThan(0);
  });

  it('keeps the drafts, and only them, apart from employment', () => {
    expect(story.relationships.filter(item => item.draft).map(item => item.key).sort()).toEqual([
      story.cases.preHireAnalyst, story.cases.preHireOperator,
    ].sort());
  });

  it('adds them after every earlier relationship and person, so that shares built on the first ones do not move', () => {
    const newcomers = [
      story.cases.preHireOperator, story.cases.preHireAnalyst, story.cases.preHireIntern, story.cases.recentHireOnTrial, story.cases.undisclosedDismissal,
    ];
    expect(story.relationships.slice(-newcomers.length).map(item => item.key)).toEqual(newcomers);
    expect(story.persons.slice(-newcomers.length).map(item => item.key)).toEqual(newcomers.map(key => relationshipOf(key).person));
  });
});

describe('the story bound to an Organization', () => {
  it('derives every date from the anchor', () => {
    expect(dateFrom(anchor, { years: -1, months: -2, days: 3 })).toBe('2025-09-17');
    expect(bound.date({ days: 21 })).toBe('2026-12-05');
    expect(bound.relationship(story.cases.preHire).start).toBe('2026-11-17');
    const later = bindStory(story, { organizationId: 'org-demo-a', anchor: LocalDate.parse('2027-03-01') });
    expect(later.relationship(story.cases.preHire).start).toBe('2027-03-04');
    expect(later.relationship(story.cases.terminated).end).toBe(dateFrom(LocalDate.parse('2027-03-01'), { months: -5, days: -9 }));
  });

  it('keeps the anchor inside dataset coverage', () => {
    const coverage = { from: LocalDate.parse('2026-01-01'), to: LocalDate.parse('2027-12-31') };
    expect(anchorWithin(LocalDate.parse('2026-11-14'), coverage)).toBe('2026-11-14');
    expect(anchorWithin(LocalDate.parse('2025-06-30'), coverage)).toBe('2026-01-01');
    expect(anchorWithin(LocalDate.parse('2029-02-01'), coverage)).toBe('2027-12-31');
  });

  it('gives stable ids, distinct per Organization', () => {
    const again = bindStory(story, { organizationId: 'org-demo-a', anchor: LocalDate.parse('2027-01-01') });
    const other = bindStory(story, { organizationId: 'org-demo-b', anchor });
    expect(again.relationships.map(item => item.id)).toEqual(bound.relationships.map(item => item.id));
    expect(again.id('approvals:route:default')).toBe(bound.id('approvals:route:default'));
    const otherIds = new Set(other.relationships.map(item => item.id));
    expect(bound.relationships.some(item => otherIds.has(item.id))).toBe(false);
    const ids = [bound.legalEntities, bound.units, bound.persons, bound.relationships].flat().map(item => item.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('resolves references to ids and finds records by key', () => {
    const officer = bound.relationship(story.cases.twoRelationships[1]);
    const employee = bound.relationship(story.cases.twoRelationships[0]);
    expect(officer.personId).toBe(employee.personId);
    expect(officer.legalEntityId).not.toBe(employee.legalEntityId);
    expect(officer.kind).toBe('officer');
    expect(bound.persona('manager').relationshipId).toBe(bound.id('relationship:production-coordinator'));
    expect(bound.persona('manager').personId).toBe(bound.id('person:adriana-cavalcante'));
    expect(bound.persona('payroll_approver').personId).toBe(bound.id('person:renata-viana'));
    expect(bound.unlinkedPersona('processor')).toMatchObject({ name: 'Lívia Mattos', organisation: 'Contábil Aroeira' });
    expect(() => bound.relationship('relationship:nobody')).toThrow(/no Employment Relationship "relationship:nobody"/);
    expect(bound.fictionalCpf('tasks:witness')).toBe(bound.fictionalCpf('tasks:witness'));
  });
});
