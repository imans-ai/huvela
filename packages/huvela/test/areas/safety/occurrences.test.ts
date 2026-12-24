import { expect, it } from 'vitest';
import { concludeInvestigation, consentToEthicsHandover, dismiss, markDuplicate, occurrences, openInvestigation, referToEthicsChannel, referralInstructions, reportOccurrence, reportOnBehalf, reportUnattributed, triage, waiveInvestigation } from '../../../server/areas/safety';
import { getEthicsReferral, listEthicsReferrals, saveEthicsChannel } from '../../../server/areas/governance';
import { runDue } from '../../../server/kernel/scheduler';
import { addCatalogItem, deactivateCatalogItem } from '../../../server/kernel/catalog';
import occurrencesRoute from '../../../server/api/huvela/ui/safety/occurrences.get';
import { Instant, LocalDate, manualClock } from '../../../server/kernel/time';
import { type AccessSubject, type TestContext, auditEventsOf, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';
import { testEstablishment } from '../people/placement';

it('concludes a near miss using an active Organization cause factor and retains the recorded code after deactivation', async () => {
  const on = LocalDate.parse('2026-11-14');
  const clock = manualClock(Instant.parse('2026-11-14T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage'], dataClasses: ['employment'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const investigator = t.people.addRelationship({ name: 'Fictional Investigator', legalEntityId, start: on });
  const establishmentId = await testEstablishment(t, legalEntityId);
  const report = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'near_miss', account: 'A crate nearly fell.' });
  await expectAuditEvent(t, { action: 'safety.occurrence.triaged' }, () => triage(t.ctx, {
    id: report.id, kind: 'near_miss', consequence: 'none', potentialSeverity: 'high',
  }, { expectedVersion: report.version }));
  const investigation = await openInvestigation(t.ctx, { id: report.id, team: [investigator.personId] });
  const conclusion = { id: report.id, causes: [{ level: 'underlying', barrier: 'engineering', factor: 'storage_layout', text: 'No physical retention.' }], timeline: [{ on, fact: 'A crate nearly fell.' }], conclusion: 'The shelf lacked a barrier.', measures: 'Install retention.' } as const;
  const input = { ...conclusion, causes: [...conclusion.causes], timeline: [...conclusion.timeline] };
  await expect(concludeInvestigation(t.ctx, input)).rejects.toMatchObject({ code: 'invalid_input' });
  const item = await addCatalogItem(t.ctx, { kind: 'safety.cause_factor', code: 'storage_layout', labels: { en: 'Storage layout' }, activeFrom: on });
  await expect(concludeInvestigation(t.ctx, input, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await expectAuditEvent(t, { action: 'safety.investigation.concluded' }, () => concludeInvestigation(t.ctx, input, { expectedVersion: investigation.version }));
  const nextDay = LocalDate.addDays(on, 1);
  await deactivateCatalogItem(t.ctx, { id: item.id!, from: nextDay });
  clock.set(Instant.parse('2026-11-15T12:00:00Z'));
  expect(await occurrences(t.ctx, { id: report.id, role: 'triager' })).toEqual([expect.objectContaining({ causes: input.causes })]);
  await expect(concludeInvestigation(t.ctx, input)).rejects.toMatchObject({ details: { rule: 'investigation_closed' } });
});

it('records a report and dismisses it only at the current version', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage'], dataClasses: ['employment', 'health_occupational'] });
  const [entity] = await testLegalEntities(t, 1);
  const establishmentId = await testEstablishment(t, entity!);
  const report = await expectAuditEvent(t, { action: 'safety.occurrence.reported' }, () => reportOccurrence(t.ctx, {
    establishmentId, reportedAs: 'near_miss', account: 'A crate nearly fell.',
  }));
  expect(await occurrences(t.ctx, { role: 'triager' })).toEqual([expect.objectContaining({ id: report.id, account: 'A crate nearly fell.', state: 'reported' })]);
  await expect(dismiss(t.ctx, { id: report.id, reason: 'Recorded in error' }, { expectedVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
  await dismiss(t.ctx, { id: report.id, reason: 'Recorded in error' }, { expectedVersion: report.version });
  expect(await occurrences(t.ctx, { role: 'triager' })).toEqual([expect.objectContaining({ state: 'dismissed' })]);
});

it('never names the reporter on an unattributed report and seals referred accounts out of every register', async () => {
  const clock = manualClock(Instant.parse('2026-11-14T12:00:00Z'));
  const t = await createTestContext({ permissions: 'all', clock });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage'], dataClasses: ['employment'] });
  const establishmentId = await testEstablishment(t, (await testLegalEntities(t, 1))[0]!);
  const report = await reportUnattributed(t.ctx, { establishmentId, reportedAs: 'hazard', account: 'Fictional safety report' });
  expect((await auditEventsOf(t)).filter(event => event.action === 'safety.occurrence.reported')).toEqual([expect.objectContaining({ actor: expect.objectContaining({ kind: 'unattributed' }) })]);
  expect(await occurrences(t.ctx, { role: 'reporter' })).toEqual([]);
  const triager = await occurrences(t.ctx, { role: 'triager', id: report.id });
  expect(triager[0]).not.toHaveProperty('reporter');
  await expect(reportUnattributed(t.ctx, { establishmentId, reportedAs: 'hurt', account: 'Fictional' })).rejects.toMatchObject({ code: 'invalid_input' });
  await referToEthicsChannel(t.ctx, { id: report.id });
  expect(await occurrences(t.ctx, { role: 'triager', id: report.id })).toEqual([]);
  const named = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hazard', account: 'Fictional named report' });
  await referToEthicsChannel(t.ctx, { id: named.id });
  expect(await referralInstructions(t.ctx, { id: named.id })).toEqual({ address: null, canConsent: false });
  clock.set(Instant.parse('2027-02-13T12:00:00Z'));
  await runDue(t.ctx);
  expect((await auditEventsOf(t)).filter(event => event.action === 'safety.referral.text_disposed')).toHaveLength(2);
});

it('only transfers a sealed named occurrence to Governance after the reporter consents', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage'], dataClasses: ['employment'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const person = t.people.addRelationship({ name: 'Fictional reporter', legalEntityId, start: LocalDate.parse('2025-01-01') });
  await linkFor(t, t, person.personId);
  await saveEthicsChannel(t.ctx, { address: 'ethics@example.invalid', receiving: true });
  const text = 'Fictional sealed account';
  const report = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hazard', account: text });
  await referToEthicsChannel(t.ctx, { id: report.id });
  expect(await listEthicsReferrals(t.ctx, {})).toEqual({ items: [] });
  const result = await consentToEthicsHandover(t.ctx, { id: report.id, consent: true });
  if (result.status !== 'handed_over') throw new Error('Expected an Ethics Referral');
  expect(await getEthicsReferral(t.ctx, { id: result.referralId })).toMatchObject({ sourceArea: 'safety', reporterShared: true, text });
});

it('separates manager and committee projections and refuses a manager waiver or a cause that names a person by id', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await grantFor(t, t, { capabilities: ['huvela.safety.occurrences_manage', 'huvela.safety.committee_view'] });
  const legalEntityId = (await testLegalEntities(t, 1))[0]!;
  const establishmentId = await testEstablishment(t, legalEntityId);
  const start = LocalDate.parse('2025-01-01');
  const manager = t.people.addRelationship({ name: 'Fictional Manager', legalEntityId, start });
  const worker = t.people.addRelationship({ name: 'Fictional Worker', legalEntityId, start, managerId: manager.relationshipId });
  const investigator = t.people.addRelationship({ name: 'Fictional Investigator', legalEntityId, start });
  await linkFor(t, t, manager.personId);
  const outsider = t.people.addRelationship({ name: 'Fictional Non-report', legalEntityId, start });
  const input = { establishmentId, relationshipId: worker.relationshipId, reportedAs: 'hurt', account: 'Fictional private account' } as const;
  await expect(reportOnBehalf(t.ctx, { ...input, relationshipId: outsider.relationshipId })).rejects.toMatchObject({ code: 'no_access' });
  const report = await expectAuditEvent(t, { action: 'safety.occurrence.reported' }, () => reportOnBehalf(t.ctx, input));
  expect(await occurrences(t.ctx, { id: report.id, role: 'triager' })).toEqual([expect.objectContaining({ reporter: expect.objectContaining({ onBehalfOf: worker.relationshipId }) })]);
  await triage(t.ctx, { id: report.id, kind: 'accident', consequence: 'first_aid', potentialSeverity: 'high', parties: [{ relationshipId: worker.relationshipId, injured: true, role: 'operator' }], witnesses: [{ name: 'Fictional Witness' }] });
  const projections = [
    { role: 'manager', expected: { injured: true } },
    { role: 'committee', expected: { parties: [{ role: 'operator', injured: true }] } },
  ] as const;
  for (const { role, expected } of projections) {
    const rows = await occurrences(t.ctx, { role });
    expect(rows).toEqual([expect.objectContaining(expected)]);
    for (const hidden of ['account', 'reporter', 'witnesses', 'codes']) expect(rows[0]).not.toHaveProperty(hidden);
    expect(JSON.stringify(rows)).not.toContain(worker.relationshipId);
  }
  await expect(waiveInvestigation(t.ctx, { id: report.id, reason: 'Fictional' })).rejects.toMatchObject({ code: 'no_access' });
  await expect(openInvestigation(t.ctx, { id: report.id, team: [worker.personId] })).rejects.toMatchObject({ details: { rule: 'investigator_conflict' } });
  await openInvestigation(t.ctx, { id: report.id, team: [investigator.personId] });
  const cause = { level: 'immediate', barrier: 'engineering', factor: 'maintenance', text: 'Guard unavailable', personId: worker.personId } as const;
  await expect(concludeInvestigation(t.ctx, { id: report.id, causes: [cause], timeline: [{ on: start, fact: 'Guard unavailable' }], measures: 'Replace guard', conclusion: 'Guard failed' })).rejects.toMatchObject({ code: 'invalid_input' });
  const duplicate = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hurt', account: 'Fictional second report' });
  await expect(markDuplicate(t.ctx, { id: duplicate.id, duplicateOf: report.id })).resolves.toMatchObject({ state: 'duplicate' });
});

async function arrangeInjury(t: TestContext, subject: Pick<AccessSubject, 'legalEntityId' | 'relationshipId'>) {
  const establishmentId = await testEstablishment(t, subject.legalEntityId);
  const report = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hurt', account: 'Fictional injury for access cases' });
  await triage(t.ctx, { id: report.id, kind: 'accident', consequence: 'first_aid', potentialSeverity: 'high',
    codes: { accidentType: '1' }, parties: [{ relationshipId: subject.relationshipId, role: 'worker', injured: true, injury: { bodyPart: '123', nature: '456' } }],
  });
  return { request: { query: { id: report.id } }, markers: [report.id] };
}

describeAccessCases({
  name: 'Safety occurrence register', route: occurrencesRoute,
  async arrange(t) {
    const establishmentId = await testEstablishment(t, (await testLegalEntities(t, 1))[0]!);
    const receipt = await reportOccurrence(t.ctx, { establishmentId, reportedAs: 'hazard', account: 'Fictional hazard' });
    return { query: { id: receipt.id } };
  },
  anotherOrganization: response => expect(response.body).toEqual([]),
  population: { capability: 'huvela.safety.occurrences_manage', expect: 'absent', arrange: arrangeInjury },
  dataClasses: { capability: 'huvela.safety.occurrences_manage', classes: ['health_occupational'], fields: ['consequence', 'codes', 'injury'], arrange: arrangeInjury },
});
