import { expect, it } from 'vitest';
import { certificationStatus, changeSession, complianceMatrix, decideRecognition, exempt, grantFromRecord, holdings, publishItemVersion, reactToTrainingTrigger, recognise, recordAttendance, registerRequirementSource, saveCertification, saveInstructor, saveItem, scheduleSession, sealSession, trainingStartCheck } from '../../../server/areas/learning';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { defineCommand } from '../../../server/kernel/http';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentDefaults);
const d = LocalDate.parse;
const reactToReturn = defineCommand('learning.testAbsenceReturn', reactToTrainingTrigger);

it('joins an external requirement to recognised holding evidence and never exempts safety', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  const worker = t.people.addRelationship({ name: 'Rui Luz', legalEntityId: entity!, start: d('2026-01-01') });
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.recognise', 'huvela.learning.compliance', 'huvela.learning.exempt'], dataClasses: ['development'] });
  const date = d('2026-05-01');
  const certificationCode = 'forklift';
  const unregister = registerRequirementSource({ key: 'test-safety', requirementsFor: async () => [{ certificationCode, reason: 'Operating duty', due: date, beforeStart: true }] });
  try {
    await saveCertification(t.ctx, { code: certificationCode, title: 'Forklift', effectiveFrom: worker.start, validity: { kind: 'duration', months: 12 }, scope: 'employer' });
    const status = (on: LocalDate, code = certificationCode) => certificationStatus(t.ctx, { relationshipId: worker.relationshipId, certificationCodes: [code], date: on });
    expect(await status(date)).toMatchObject([{ status: 'due' }]);
    expect(await status(date, 'missing')).toMatchObject([{ status: 'unknown' }]);
    expect(await complianceMatrix(t.ctx, { date })).toMatchObject({ rows: [{ certificationCode, status: 'due' }] });
    expect(await trainingStartCheck.check(t.ctx, { relationshipId: worker.relationshipId, start: date })).toMatchObject([{ code: 'required_training' }]);
    await expect(exempt(t.ctx, { relationshipId: worker.relationshipId, source: 'test-safety', reason: 'Not needed', until: date })).rejects.toMatchObject({ details: { rule: 'external_requirement_not_exemptible' } });
    const proposal = await recognise(t.ctx, { relationshipId: worker.relationshipId, certificationCode, completedOn: d('2026-01-05'), reusedDates: [d('2026-01-02')], note: 'Practical content reviewed', minutes: 120 });
    const outsider = await t.asUser({ id: 'outside' }, { permissions: ['huvela.learning.manage'] });
    await expect(decideRecognition(outsider.ctx, { id: proposal.id, decision: 'accepted', effectiveOn: date })).rejects.toMatchObject({ code: 'no_permission' });
    await expectAuditEvent(t, { action: 'learning.recognition.decided' }, () => decideRecognition(t.ctx, { id: proposal.id, decision: 'accepted', effectiveOn: date }, { expectedVersion: proposal.version }));
    expect(await status(date)).toMatchObject([{ status: 'met', validUntil: '2027-01-02' }]);
    expect(await status(d('2027-01-03'))).toMatchObject([{ status: 'expired' }]);
  }
  finally {
    unregister();
  }
});

it('grants from sealed training, then a long return makes it due without suspending it', async () => {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [entity] = await testLegalEntities(t, 1);
  const start = d('2024-01-01');
  const worker = t.people.addRelationship({ name: 'Rui Luz', start, legalEntityId: entity! });
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.record', 'huvela.learning.compliance'], dataClasses: ['development'] });
  const instructor = await saveInstructor(t.ctx, { personId: worker.personId, name: 'Rui Luz', qualification: 'Plant instructor' });
  const item = await saveItem(t.ctx, { code: 'operations', definition: { title: 'Plant operations', activities: [{ key: 'main', kind: 'session_attendance', required: true }] } });
  const published = await publishItemVersion(t.ctx, { itemId: item.id });
  const certificationCode = 'plant_operations';
  await saveCertification(t.ctx, { code: certificationCode, title: 'Plant operations', effectiveFrom: start, scope: 'employer', validity: { kind: 'none' }, absenceDays: 180,
    grants: [{ itemVersionId: published.id, kind: 'initial' }],
  });
  const session = await scheduleSession(t.ctx, { itemVersionId: published.id, legalEntityId: entity!, instructorIds: [instructor.id], seats: 1,
    dates: [{ place: 'Plant', zone: TimeZone.parse('UTC'), from: Instant.parse('2026-01-03T12:00:00Z'), to: Instant.parse('2026-01-03T13:00:00Z') }],
  });
  const open = await changeSession(t.ctx, { ...session.plan, sessionId: session.id, state: 'open' });
  await recordAttendance(t.ctx, { sessionId: session.id, sessionDateId: open.plan.dates[0]!.id, rows: [{ relationshipId: worker.relationshipId, mark: { state: 'present' } }] });
  const closed = await changeSession(t.ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
  await changeSession(t.ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
  const { recordIds } = await sealSession(t.ctx, { sessionId: session.id });
  await expectAuditEvent(t, { action: 'learning.holding.granted' }, () => grantFromRecord(t.ctx, { recordId: recordIds[0]! }));
  const date = d('2026-11-10');
  const status = () => certificationStatus(t.ctx, { relationshipId: worker.relationshipId, certificationCodes: [certificationCode], date });
  expect(await status()).toMatchObject([{ status: 'met' }]);
  await expectAuditEvent(t, { action: 'learning.retraining.raised' }, () => reactToReturn(t.ctx, { relationshipId: worker.relationshipId, date, sourceRef: 'absence:return', absenceDays: 181 }));
  expect(await status()).toMatchObject([{ status: 'eventual_due' }]);
  expect(await holdings(t.ctx, { personId: worker.personId, date })).toMatchObject([{ state: 'active' }]);
});
