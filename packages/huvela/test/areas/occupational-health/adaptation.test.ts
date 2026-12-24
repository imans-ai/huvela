import { expect, it, vi } from 'vitest';
import { adaptationPlanDetail, adaptationWorklist, determinationWorklist, quotaWorklist, adaptationPlans, endRestriction, expectReturn, fitnessForReturn, occupationalReturnExpected, openExam, openPlan, recordAppointment, recordQuotaAssessment, restrictionsAt, rosterConstraints, saveAccommodation, saveRestriction } from '../../../server/areas/occupational-health';
import { confirmRelationship, createPerson, draftRelationship, peoplePortAdapter, protectedRecordOf, recordQuotaEligibility, verifyQuotaTranscription } from '../../../server/areas/people';
import { recordAbsence } from '../../../server/areas/time-off';
import type { PeoplePort } from '../../../server/kernel/people-port';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { defineQuery } from '../../../server/kernel/http';
import { newId } from '../../../server/kernel/ids';
import { drainOutbox, subscribe } from '../../../server/kernel/outbox';
import { Instant, LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';
import { placementFacts } from '../people/placement';

const constraints = defineQuery('occupational-health.testRosterConstraints', rosterConstraints.constraints);
const returnFitness = defineQuery('occupational-health.testReturnFitness', fitnessForReturn);
registerDefaults('documents', documentDefaults);

it('projects a functional restriction, keeps it after review, and groups measures in a plan', async () => {
  const t = await createTestContext({ permissions: 'all' });
  const [entity] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.occupational_health.view', 'huvela.occupational_health.adaptation_manage', 'huvela.occupational_health.determine', 'huvela.occupational_health.exams_manage'], dataClasses: ['directory', 'personal_identity', 'employment', 'health_occupational'] });
  const from = LocalDate.parse('2026-10-01');
  const reviewOn = LocalDate.parse('2026-10-05');
  const date = LocalDate.parse('2026-10-06');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  const { relationship: { id: relationshipId } } = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity!, kind: 'employee', start: from, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity!) });
  const restriction = await expectAuditEvent(t, { action: 'occupational-health.restriction.saved', subject: { personId: person.id } }, () => saveRestriction(t.ctx, { relationshipId, from, reviewOn, type: 'no_night_work' }));
  expect(await restrictionsAt(t.ctx, { relationshipId, date })).toEqual([expect.objectContaining({ type: 'no_night_work', reviewOverdue: true })]);
  const plan = await openPlan(t.ctx, { relationshipId, from, origin: 'return', restrictionIds: [restriction.id] });
  expect(await adaptationWorklist(t.ctx, { view: 'follow_up' })).toMatchObject({ total: 0 });
  expect(await adaptationWorklist(t.ctx, { view: 'plans' })).toMatchObject({ items: [{ id: plan.id, state: 'open', canAdvance: true }] });
  expect(await determinationWorklist(t.ctx, { view: 'restrictions' })).toMatchObject({ items: [{ id: restriction.id, type: 'no_night_work' }] });
  const measure = await saveAccommodation(t.ctx, { planId: plan.id, type: 'schedule', ownerPersonId: person.id, dueOn: date });
  expect(await adaptationPlans(t.ctx, { relationshipId })).toEqual([expect.objectContaining({ id: plan.id, accommodations: [expect.objectContaining({ id: measure.id, state: 'proposed' })] })]);
  const edit = { planId: plan.id, accommodationId: measure.id, type: 'schedule' as const, ownerPersonId: person.id, dueOn: date, state: 'agreed' as const };
  await saveAccommodation(t.ctx, edit, { expectedVersion: measure.version });
  await expect(saveAccommodation(t.ctx, edit, { expectedVersion: measure.version })).rejects.toMatchObject({ code: 'version_conflict' });
  expect(await adaptationPlanDetail(t.ctx, { planId: plan.id })).toMatchObject({ accommodations: [{ id: measure.id, state: 'agreed' }] });
  expect(await constraints(t.ctx, { relationshipIds: [relationshipId], from: date, to: date })).toEqual([{ relationshipId, from, to: null, limit: 'night_work', maxDailySeconds: null }]);
  await expect(endRestriction(t.ctx, { restrictionId: restriction.id, on: from })).rejects.toMatchObject({ code: 'invalid_input' });
  await expect(endRestriction(t.ctx, { restrictionId: restriction.id, on: date }, { expectedVersion: 33 })).rejects.toMatchObject({ code: 'version_conflict' });
  const absenceId = newId();
  expect(await returnFitness(t.ctx, { relationshipId, absenceId })).toBe('unknown');
  const exam = await openExam(t.ctx, { relationshipId, purpose: 'return', anchor: absenceId, dueOn: date });
  expect(await returnFitness(t.ctx, { relationshipId, absenceId })).toBe('unknown');
  await recordAppointment(t.ctx, { examId: exam.id, at: Instant.parse(`${date}T14:00:00Z`), place: 'Fictional clinic' });
  expect(await returnFitness(t.ctx, { relationshipId, absenceId })).toBe('pending');
});

it('records clinical evidence and sends People only the administrative quota conclusion', async () => {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  const [entity] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.protected.manage', 'huvela.protected.read', 'huvela.occupational_health.quota_assess'] });
  await ensureDefaults(t.ctx);
  const assessedOn = LocalDate.parse('2026-10-01');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  const { relationship: { id: relationshipId } } = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity!, kind: 'employee', start: assessedOn, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity!) });
  await confirmRelationship(t.ctx, { relationshipId });
  await recordQuotaEligibility(t.ctx, { personId: person.id, legalEntityId: entity!, status: 'pending', assessedOn });
  expect(await quotaWorklist(t.ctx, {})).toMatchObject({ items: [{ state: 'pending', type: 'declaration' }] });
  const file = { name: 'fictional-report.pdf', content: Buffer.from('%PDF-1.4\n% Fictional assessment\n%%EOF\n').toString('base64') };
  const result = await expectAuditEvent(t, { action: 'occupational-health.quota_assessment.recorded', subject: { personId: person.id } }, () => recordQuotaAssessment(t.ctx, {
    relationshipId, status: 'eligible', qualification: 'rehabilitated', assessedOn, assessor: { name: 'Fictional Clinician', council: 'CRM', registration: 'DEMO' }, file,
  }));
  expect((await protectedRecordOf(t.ctx, { personId: person.id })).quotas.filter(row => !row.supersededAt)).toMatchObject([{ status: 'eligible', assessmentId: result.id, verification: 'verified', evidenceDocumentId: null }]);
  expect(await quotaWorklist(t.ctx, {})).toMatchObject({ total: 0 });
  const transcription = await recordQuotaEligibility(t.ctx, { personId: person.id, legalEntityId: entity!, status: 'eligible', assessedOn,
    basis: { kind: 'transcribed', qualification: 'certified_disability', assessorName: 'External Clinician', council: 'CRM', registration: 'DEMO-EXT', file } });
  const external = transcription.quotas.find(row => !row.supersededAt)!;
  expect(await quotaWorklist(t.ctx, {})).toMatchObject({ items: [{ id: external.id, state: 'unverified' }] });
  await expectAuditEvent(t, { action: 'people.quota_eligibility.verified' }, () => verifyQuotaTranscription(t.ctx, { id: external.id }, { expectedVersion: external.version }));
  expect((await protectedRecordOf(t.ctx, { personId: person.id })).quotas.find(row => !row.supersededAt)).toMatchObject({ id: external.id,
    source: 'transcribed', evidenceDocumentId: external.evidenceDocumentId, verification: 'verified' });
  expect(await quotaWorklist(t.ctx, {})).toMatchObject({ total: 0 });
});

it('publishes one coordinated return per absence even on repeated commands', async () => {
  const t = await createTestContext({ permissions: 'all' });
  for (const key of Object.keys(peoplePortAdapter) as (keyof PeoplePort)[]) {
    vi.spyOn(t.people, key).mockImplementation(peoplePortAdapter[key] as never);
  }
  const [entity] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.people.view', 'huvela.people.manage', 'huvela.time_off.view', 'huvela.time_off.manage', 'huvela.occupational_health.adaptation_manage'] });
  const startsOn = LocalDate.parse('2026-12-01');
  const endsOn = LocalDate.parse('2026-12-04');
  const person = await createPerson(t.ctx, { civilIdentity: { legalName: 'Fictional Worker', givenNames: 'Fictional', familyNames: 'Worker', birthDate: LocalDate.parse('1990-05-02') } });
  const { relationship: { id: relationshipId } } = await draftRelationship(t.ctx, { personId: person.id, legalEntityId: entity!, kind: 'employee', start: startsOn, contractTerms: { contractType: 'indefinite' }, facts: await placementFacts(t, entity!) });
  await confirmRelationship(t.ctx, { relationshipId });
  const { id: absenceId } = await recordAbsence(t.ctx, { relationshipId, typeCode: 'generic.sickness', startsOn, endsOn });
  const events: unknown[] = [];
  const unsubscribe = subscribe(occupationalReturnExpected, {
    name: 'occupational-health.testReturn',
    async handle(_ctx, event) {
      events.push(event.data);
    },
  });
  try {
    await expectReturn(t.ctx, { relationshipId, absenceId });
    await expectReturn(t.ctx, { relationshipId, absenceId });
    await drainOutbox(t.ctx);
    expect(events).toEqual([{ relationshipId, absenceId, effectiveDate: '2026-12-05' }]);
  }
  finally {
    unsubscribe();
  }
});
