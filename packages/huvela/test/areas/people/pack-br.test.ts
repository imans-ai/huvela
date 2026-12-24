/**
 * The Brazil pack through the `people` and `org` entry points, with the `br` pack registered by the
 * composition root as in production: a Person of a Brazilian Legal Entity is confirmed only with a
 * valid CPF; a CPF held by another Person is a conflict; a category outside Tabela 01 is refused,
 * the apprentice's category asks for a training entity and a term, and an intern takes no
 * employee-series number; a Job with a CBO outside the dataset is refused; the capability map and
 * the Country packs page show the ports and the datasets. Identifier values never reach the audit
 * trail or the outbox.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { addIdentifier, confirmRelationship, createExternalParty, createPerson, draftRelationship, traits } from '../../../server/areas/people';
import { demo as personsDemo } from '../../../server/areas/people/identity/persons/demo';
import { demo as relationshipsDemo } from '../../../server/areas/people/relationships/core/demo';
import { peopleContractTerms, peopleRelationship } from '../../../server/areas/people/relationships/core/schema';
import { demo as orgDemo } from '../../../server/areas/org/demo';
import { listJobs, saveJob } from '../../../server/areas/org';
import { countryCapabilities, countryPacks } from '../../../server/kernel/country';
import type { Id } from '../../../server/kernel/ids';
import { outboxEvent } from '../../../server/kernel/outbox/schema';
import { createLegalEntity } from '../../../server/kernel/structure';
import { LocalDate, TimeZone } from '../../../server/kernel/time';
import { bindStory } from '../../../server/demo/domain/story';
import { loadDemo } from '../../../server/demo/runner';
import { story } from '../../../server/demo/story';
import { cnpjOf, fictionalCnpjRoot, fictionalCpf } from '../../../server/demo/domain/numbers';
import { demo as structureDemo } from '../../../server/kernel/structure/demo';
import { type TestContext, auditEventsOf, createTestContext, grantFor } from '../../support';
import { placementFacts } from './placement';

const day = (text: string) => LocalDate.parse(text);
const PEOPLE = ['huvela.people.view', 'huvela.people.manage', 'huvela.people.export'];
const CPF = fictionalCpf('pack-br-test:first');
const OTHER_CPF = fictionalCpf('pack-br-test:second');
const civil = { legalName: 'Luíza Prado Teixeira', givenNames: 'Luíza', familyNames: 'Prado Teixeira', birthDate: day('1994-03-18') };

async function brazilian(): Promise<{ t: TestContext; entity: Id }> {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: PEOPLE });
  const entity = await createLegalEntity(t.ctx, {
    country: 'BR',
    taxId: cnpjOf(fictionalCnpjRoot('pack-br-test:company'), 1),
    legalName: 'Empresa Teste Pacote Brasil Ltda.',
    currency: 'BRL',
    timeZone: TimeZone.parse('America/Sao_Paulo'),
  });
  return { t, entity: entity.id };
}

describe('a Person of a Brazilian Legal Entity', () => {
  it('is confirmed only with a valid CPF, and the CPF is the primary scheme', async () => {
    const { t, entity } = await brazilian();
    const personId = (await createPerson(t.ctx, { civilIdentity: civil })).id;
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity) });
    expect(drafted).toMatchObject({ pack: 'br', recordsOnly: false, findings: [] });
    expect(drafted.review.statutory).toBe('partial');
    await expect(confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'primary_identifier_required' }, params: { schemes: 'cpf' } });
    const wrong = `${CPF.slice(0, 10)}${(Number(CPF[10]) + 1) % 10}`;
    await expect(addIdentifier(t.ctx, { personId, scheme: 'cpf', issuingCountry: 'BR', value: wrong })).rejects.toMatchObject({ code: 'invalid_input' });
    await addIdentifier(t.ctx, { personId, scheme: 'cpf', issuingCountry: 'BR', value: CPF });
    const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    expect(confirmed.relationship).toMatchObject({ recordState: 'confirmed', registrationNumber: '000001' });
    expect(await traits(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-02') })).toMatchObject({ kind: 'employee', category: '101' });

    const trail = JSON.stringify([await auditEventsOf(t), await t.db.select().from(outboxEvent).where(eq(outboxEvent.organizationId, t.organization.id))]);
    expect(trail).not.toContain(CPF);
    expect(trail).not.toContain(wrong);
  });

  it('cannot hold a CPF another Person holds', async () => {
    const { t } = await brazilian();
    await createPerson(t.ctx, { civilIdentity: civil, identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: OTHER_CPF }] });
    const second = await createPerson(t.ctx, { civilIdentity: { ...civil, legalName: 'Marina Prado Teixeira', givenNames: 'Marina' } });
    await expect(addIdentifier(t.ctx, { personId: second.id, scheme: 'cpf', issuingCountry: 'BR', value: OTHER_CPF }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'identifier_conflict' } });
  });
});

describe('Worker Categories of Tabela 01', () => {
  it('refuses a category outside the table and one of another kind', async () => {
    const { t, entity } = await brazilian();
    const personId = (await createPerson(t.ctx, { civilIdentity: civil })).id;
    await expect(draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: '999' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_category' } });
    await expect(draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: '901' } }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'unknown_category' } });
  });

  it('asks the apprentice for a training entity and a term, and confirms it with them', async () => {
    const { t, entity } = await brazilian();
    const personId = (await createPerson(t.ctx, { civilIdentity: civil, identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: CPF }] })).id;
    const bare = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: '103' } });
    expect(bare.findings.map(finding => finding.field)).toEqual(expect.arrayContaining([['plannedEnd'], ['externalPartyId']]));
    const trainingEntity = await createExternalParty(t.ctx, { type: 'organization', name: 'Instituto Lumiar', country: 'BR', roles: ['training_entity'] });
    const tooLong = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: '103', contractType: 'fixed_term', contractSubtype: 'apprenticeship', plannedEnd: day('2028-12-01'), externalPartyId: trainingEntity.id }, facts: await placementFacts(t, entity) });
    expect(tooLong.findings).toEqual([expect.objectContaining({ field: ['plannedEnd'], labelKey: 'huvela.people.relationships_core.errors.term_too_long' })]);
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'employee', start: day('2026-12-01'), contractTerms: { category: '103', contractType: 'fixed_term', contractSubtype: 'apprenticeship', plannedEnd: day('2028-11-30'), externalPartyId: trainingEntity.id }, facts: await placementFacts(t, entity) });
    expect(drafted.findings).toEqual([]);
    await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    expect(await traits(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-02') })).toMatchObject({ kind: 'employee', category: '103', mayManage: false });
  });

  it('gives an intern the internship term and no employee-series number', async () => {
    const { t, entity } = await brazilian();
    const personId = (await createPerson(t.ctx, { civilIdentity: civil, identifiers: [{ scheme: 'cpf', issuingCountry: 'BR', value: CPF }] })).id;
    const school = await createExternalParty(t.ctx, { type: 'organization', name: 'Escola Lumiar', country: 'BR', roles: ['school'] });
    const drafted = await draftRelationship(t.ctx, { personId, legalEntityId: entity, kind: 'intern', start: day('2026-12-01'), contractTerms: { contractType: 'fixed_term', contractSubtype: 'internship', plannedEnd: day('2027-11-30'), externalPartyId: school.id }, facts: await placementFacts(t, entity) });
    expect(drafted.findings).toEqual([]);
    const confirmed = await confirmRelationship(t.ctx, { relationshipId: drafted.relationship.id }, { expectedVersion: 1 });
    expect(confirmed.relationship).toMatchObject({ recordState: 'confirmed', registrationNumber: null });
    expect(await traits(t.ctx, { relationshipId: drafted.relationship.id, date: day('2026-12-02') })).toMatchObject({ kind: 'intern', category: '901' });
  });
});

describe('Jobs, the capability map and the Country packs page', () => {
  it('refuses a Job whose CBO is not in the dataset, and keeps a valid one in the Brazilian part', async () => {
    const { t } = await brazilian();
    await expect(saveJob(t.ctx, { code: 'ANA-09', title: 'Analista', packData: { br: { cbo: '999999' } }, validFrom: day('2026-01-01') }))
      .rejects.toMatchObject({ code: 'invalid_input', i18nKey: 'huvela.pack.br.org.errors.cbo_unknown', details: { issues: [{ path: ['packData', 'br', 'cbo'] }] } });
    const saved = await saveJob(t.ctx, { code: 'ANA-09', title: 'Analista', packData: { br: { cbo: '2524-05', demandsProfessionalTraining: true } }, validFrom: day('2026-01-01') });
    expect(saved.current).toMatchObject({ packData: { br: { cbo: '252405', demandsProfessionalTraining: true } } });
  });

  it('shows the three ports as partial for Brazil, and the datasets with their coverage, the CBO incomplete', async () => {
    const { t } = await brazilian();
    const view = await countryCapabilities(t.ctx, { country: 'BR', on: day('2026-11-14') });
    for (const port of ['people.identity', 'people.relationship', 'org.attributes']) {
      const row = view.capabilities.find(item => item.port === port);
      expect(row, port).toMatchObject({ level: 'partial' });
      expect(row!.notes.length).toBeGreaterThan(0);
    }
    const brazil = (await countryPacks(t.ctx, { on: day('2026-11-14') })).packs.find(pack => pack.code === 'br')!;
    const datasets = new Map(brazil.datasets.map(item => [item.key, item]));
    for (const key of ['people.worker-categories', 'people.dependant-relations', 'people.termination-motives', 'org.cbo']) {
      expect(datasets.get(key), key).toMatchObject({ status: 'current', coverageUntil: '2027-12-31' });
    }
    expect(datasets.get('org.cbo')!.versions[0]).toMatchObject({ incomplete: 'huvela.pack.br.org.datasets.cbo_incomplete' });
    expect(datasets.get('people.worker-categories')!.versions[0]).toMatchObject({ incomplete: null });
  });
});

describe('the demo', () => {
  it('gives the Brazilian relationships Tabela 01 categories, the apprentice its own, the recent hire a trial term, and the Brazilian Jobs their CBO', async () => {
    const t = await createTestContext({ permissions: 'all' });
    await loadDemo(t.ctx, {
      seeds: [
        { module: 'structure', demo: structureDemo },
        { module: 'org', demo: { dependsOn: ['structure'], seed: orgDemo!.seed } },
        { module: 'people-persons', demo: { dependsOn: ['structure'], seed: personsDemo.seed } },
        { module: 'people-relationships', demo: { dependsOn: ['people-persons'], seed: relationshipsDemo.seed } },
      ],
    });
    const on = day('2026-11-14');
    const rows = await t.db.select().from(peopleRelationship).where(and(eq(peopleRelationship.organizationId, t.organization.id), eq(peopleRelationship.recordState, 'confirmed')));
    const categories = await Promise.all(rows.filter(row => LocalDate.compare(row.startDate, on) <= 0).map(row => traits(t.ctx, { relationshipId: row.id, date: on })));
    const codes = new Set(categories.map(item => item.category));
    for (const code of ['101', '103', '722', '901', 'employee']) expect(codes.has(code), code).toBe(true);
    expect(categories.filter(item => item.category === '103')).toEqual([expect.objectContaining({ kind: 'employee', mayManage: false })]);
    expect(categories.filter(item => item.kind === 'intern').map(item => item.category)).toEqual(['901']);

    // The recent hire on a 45 + 45 day experience contract is in its first 45 days.
    const trialHire = bindStory(story, { organizationId: t.organization.id, anchor: on }).relationship(story.cases.recentHireOnTrial);
    const [terms] = await t.db.select().from(peopleContractTerms).where(eq(peopleContractTerms.subjectId, trialHire.id));
    expect(terms).toMatchObject({ contractType: 'fixed_term', contractSubtype: 'trial', plannedEnd: trialHire.end });

    const jobs = await listJobs(t.ctx, { on });
    expect(jobs.length).toBeGreaterThan(0);
    for (const job of jobs) expect(job.packData, job.code).toMatchObject({ br: { cbo: expect.stringMatching(/^\d{6}$/) } });
    expect(jobs.find(job => job.code === 'ANA-03')!.packData).toEqual({ br: { cbo: '252405', demandsProfessionalTraining: false, differentiatedCategory: false } });
  }, 120_000);
});
