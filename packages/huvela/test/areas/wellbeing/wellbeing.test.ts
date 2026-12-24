import { describe, expect, it } from 'vitest';
import { createExternalParty } from '../../../server/areas/people';
import { closeInterestCount, enrol, interestCount, myEnrolments, openInterestCount, programmeKind, programmesFor, providerReports, roster, saveProgramme, saveProviderReport, withdraw } from '../../../server/areas/wellbeing';
import { storeDocument } from '../../../server/kernel/documents';
import { addCatalogItem } from '../../../server/kernel/catalog';
import { myAdmissions, submitAnswers } from '../../../server/kernel/questionnaire';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { TEST_NOW, type TestContext, auditEventsOf, createTestContext, grantFor, linkFor, testLegalEntities } from '../../support';

export const audience = { groups: [[]], persons: [], exclusions: { groups: [], persons: [] } };

async function setup(context?: TestContext) {
  const t = context ?? await createTestContext({ permissions: 'all' });
  const provider = await createExternalParty(t.ctx, {
    type: 'organization', name: 'Example Assistance', country: 'BR', roles: ['assistance_provider'],
  });
  const input = {
    title: 'Support', description: 'Speak to the provider directly.', providerId: provider.id, audience,
    startsOn: LocalDate.parse('2024-01-01'), endsOn: LocalDate.parse('2026-12-31'),
  };
  return { t, input };
}

async function workers(t: TestContext, n: number) {
  const [legalEntityId] = await testLegalEntities(t, 1);
  const actors = [];
  for (let i = 0; i < n; i++) {
    const person = t.people.addRelationship({ legalEntityId: legalEntityId!, start: LocalDate.parse('2024-01-01') });
    const worker = await t.asUser({ id: `wellbeing-worker-${i}` }, { permissions: ['huvela.wellbeing.view'] });
    await linkFor(t, worker, person.personId);
    actors.push({ worker, person });
  }
  return actors;
}

describe('Wellbeing Programmes', () => {
  it('refuses a roster for a sensitive category and opening a confidential service writes no audit event', async () => {
    const { t, input } = await setup();
    await expect(saveProgramme(t.ctx, { ...input, category: 'mental_health_support', kind: 'enrolment', capacity: 4 }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', params: { rule: 'wellbeing.category_kind' } });
    const saved = await saveProgramme(t.ctx, {
      ...input, category: 'mental_health_support', kind: 'confidential_service', link: 'https://assistance.example.test/',
    });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const person = t.people.addRelationship({ legalEntityId: legalEntityId!, start: input.startsOn });
    const worker = await t.asUser({ id: 'wellbeing-worker' }, { permissions: ['huvela.wellbeing.view'] });
    await linkFor(t, worker, person.personId);
    const before = await auditEventsOf(t);
    expect(before).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'wellbeing.programme.saved' })]));
    expect(await programmesFor(worker.ctx, {})).toEqual([
      expect.objectContaining({ id: saved.id, link: 'https://assistance.example.test/' }),
    ]);
    expect(await auditEventsOf(t)).toEqual(before);
  });

  it('keeps capacity, lets workers withdraw their own entries, and erases the roster after 90 days', async () => {
    const clock = manualClock(TEST_NOW);
    const { t, input } = await setup(await createTestContext({ permissions: 'all', clock }));
    const [first, second] = await workers(t, 2);
    const programme = await saveProgramme(t.ctx, { ...input, category: 'physical_activity', kind: 'enrolment', capacity: 1 });
    await grantFor(t, t, { capabilities: ['huvela.wellbeing.roster'] });
    const selection = { programmeId: programme.id };
    expect(await enrol(first!.worker.ctx, selection)).toMatchObject({ state: 'enrolled' });
    expect(await enrol(second!.worker.ctx, selection)).toMatchObject({ state: 'waiting' });
    await expect(roster(first!.worker.ctx, selection)).rejects.toMatchObject({ code: 'no_permission' });
    const manager = await t.asUser({ id: 'team-manager' }, { permissions: 'all' });
    expect(await roster(manager.ctx, selection)).toEqual([]);
    expect(await roster(t.ctx, selection)).toEqual(expect.arrayContaining([expect.objectContaining({ personId: first!.person.personId, state: 'enrolled' })]));
    await withdraw(first!.worker.ctx, selection);
    expect(await myEnrolments(second!.worker.ctx, {})).toEqual([expect.objectContaining({ state: 'enrolled' })]);
    clock.set(Instant.parse('2027-03-30T12:00:00Z'));
    expect(await roster(t.ctx, selection)).toHaveLength(2);
    clock.set(Instant.parse('2027-03-31T00:00:00Z'));
    expect(await myEnrolments(second!.worker.ctx, {})).toEqual([]);
    await runDue(t.ctx, {});
    expect(await auditEventsOf(t)).toEqual(expect.arrayContaining([expect.objectContaining({ action: 'wellbeing.roster.disposed' })]));
  });

  it.each([4, 12])('releases anonymous interest only when disclosure allows it (%d responses)', async (n) => {
    const { t, input } = await setup();
    const actors = await workers(t, n);
    const programme = await saveProgramme(t.ctx, { ...input, category: 'vaccination', kind: 'information' });
    const selection = { programmeId: programme.id };
    await openInterestCount(t.ctx, selection);
    for (const [i, { worker }] of actors.entries()) {
      const [admission] = await myAdmissions(worker.ctx, {});
      await submitAnswers(worker.ctx, { admissionId: admission!.id, answers: { interest: i % 2 === 0 ? 'yes' : 'no' } });
    }
    expect(await interestCount(t.ctx, selection)).toEqual({ state: 'pending' });
    await closeInterestCount(t.ctx, selection);
    const result = await interestCount(t.ctx, selection);
    if (n === 4) expect(result).toEqual({ state: 'insufficient' });
    else expect(result).toMatchObject({ state: 'released', item: { decision: 'shown' } });
  });

  it('stores only suppressed report cells and restricts figures to designated readers', async () => {
    const { t, input } = await setup();
    await addCatalogItem(t.ctx, { kind: 'documents.document_type', code: 'other', labels: { en: 'Other' } });
    const [legalEntityId] = await testLegalEntities(t, 1);
    await grantFor(t, t, { capabilities: ['huvela.documents.manage', 'huvela.documents.view'] });
    const programme = await saveProgramme(t.ctx, { ...input, category: 'mental_health_support', kind: 'information' });
    const document = await storeDocument(t.ctx, {
      type: 'other', legalEntityId: legalEntityId!, dataClass: 'employment', subject: { kind: programmeKind, id: programme.id },
      file: { name: 'aggregate.html', generated: 'text/html', bytes: new TextEncoder().encode('<p>Fewer than five</p>') },
    });
    const selection = { programmeId: programme.id };
    const report = { ...selection, year: 2026, quarter: 3, figures: { participants: 3, sessions: 0 }, sourceDocumentId: document.id };
    expect(await saveProviderReport(t.ctx, report)).toMatchObject({ figures: { participants: '<5', sessions: '<5' } });
    const leader = await t.asUser({ id: 'designated-hr' }, { permissions: ['huvela.wellbeing.reports'] });
    expect(await providerReports(leader.ctx, selection)).toMatchObject([{ figures: { participants: '<5' } }]);
    const manager = await t.asUser({ id: 'line-manager' }, { permissions: ['huvela.wellbeing.manage'] });
    await expect(providerReports(manager.ctx, selection)).rejects.toMatchObject({ code: 'no_permission' });
    await expect(saveProviderReport(t.ctx, report)).rejects.toMatchObject({ code: 'domain_rule_violated', params: { rule: 'wellbeing.report_exists' } });
  });
});
