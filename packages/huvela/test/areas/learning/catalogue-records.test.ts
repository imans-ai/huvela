import { describe, expect, it } from 'vitest';
import { cancelSession, certificate, changeSession, correctRecord, importTrainingRecord, issueCertificate, item, learningWorklists, publishItemVersion, recordAttendance, recordCertificateOnPaper, records, saveInstructor, saveItem, scheduleSession, sealSession, sessionRoster, sessionsITeach } from '../../../server/areas/learning';
import { learningTrainingRecord } from '../../../server/areas/learning/schema';
import { privacy } from '../../../server/areas/learning/privacy';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { acceptDocument, acceptanceToShow } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { newId } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { Instant, LocalDate, TimeZone } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, expectImmutable, grantFor, linkFor, testLegalEntities } from '../../support';

registerDefaults('access', accessDefaults);
registerDefaults('documents', documentDefaults);
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

async function setup() {
  const t = await createTestContext({ permissions: 'all' });
  await ensureDefaults(t.ctx);
  const [legalEntityId] = await testLegalEntities(t, 1);
  await grantFor(t, t, { capabilities: ['huvela.learning.view', 'huvela.learning.record', 'huvela.learning.correct'], dataClasses: ['development'] });
  const on = LocalDate.parse('2023-01-01');
  const teacher = t.people.addRelationship({ name: 'Teresa Luz', start: on, legalEntityId: legalEntityId! });
  const worker = t.people.addRelationship({ name: 'Rui Luz', start: on, legalEntityId: legalEntityId! });
  const lead = await t.asUser({ id: 'teresa' }, { permissions: ['huvela.learning.teach', 'huvela.self.use'] });
  const outsider = await t.asUser({ id: 'outside' }, { permissions: ['huvela.learning.teach'] });
  await linkFor(t, lead, teacher.personId);
  await linkFor(t, outsider, worker.personId);
  const instructor = await saveInstructor(t.ctx, { personId: teacher.personId, name: 'Teresa Luz', qualification: 'Instrutora de operações', mayBeTechnicalResponsible: true });
  const definition = { title: 'Operação de empilhadeira', programme: 'Verificação e prática acompanhada', activities: [{ key: 'classroom', kind: 'session_attendance' as const, required: true }] };
  const draft = await saveItem(t.ctx, { code: 'forklift', definition });
  const published = await expectAuditEvent(t, { action: 'learning.item.published' }, () => publishItemVersion(t.ctx, { itemId: draft.id }, { expectedVersion: draft.version }));
  const dates = [{ from: Instant.parse('2026-11-12T13:00:00Z'), to: Instant.parse('2026-11-12T15:00:00Z'), place: 'Manaus', zone: TimeZone.parse('America/Manaus') }];
  const plan = { dates, seats: 8, instructorIds: [instructor.id], technicalResponsibleId: instructor.id };
  const session = await scheduleSession(t.ctx, { ...plan, itemVersionId: published.id, legalEntityId: legalEntityId! });
  return { t, lead, worker, outsider, draft, definition, published, session };
}

describe('Learning Catalogue and Training Records', () => {
  it('pins a published revision, refuses stale changes, and cancels a session with audit', async () => {
    const { t, draft, definition, published, session } = await setup();
    await expect(saveItem(t.ctx, { id: draft.id, code: 'forklift', definition }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const updated = await saveItem(t.ctx, { id: draft.id, code: 'forklift', definition: { ...definition, title: 'Operação segura' } });
    const second = await publishItemVersion(t.ctx, { itemId: draft.id }, { expectedVersion: updated.version });
    expect(second.number).toBe(2);
    expect((await item(t.ctx, { itemId: draft.id, versionId: published.id })).versions[0]?.definition?.title).toBe(definition.title);
    const cancelled = await expectAuditEvent(t, { action: 'learning.session.cancelled', reason: 'Manutenção' }, () => cancelSession(t.ctx, { sessionId: session.id, reason: 'Manutenção' }));
    expect(cancelled).toMatchObject({ state: 'cancelled', itemVersionId: published.id });
  });

  it('limits teaching reach, seals actual attendance, and supersedes without rewriting evidence', async () => {
    const { t, lead, outsider, worker, session } = await setup();
    expect((await sessionsITeach(lead.ctx, {})).map(row => row.id)).toEqual([session.id]);
    expect(await sessionsITeach(outsider.ctx, {})).toEqual([]);
    const open = await changeSession(t.ctx, { ...session.plan, sessionId: session.id, state: 'open' });
    const mark = { sessionId: session.id, sessionDateId: session.plan.dates[0]!.id, rows: [{ relationshipId: worker.relationshipId, mark: { state: 'present' as const } }] };
    await expect(recordAttendance(outsider.ctx, mark)).rejects.toMatchObject({ code: 'not_found' });
    await recordAttendance(t.ctx, mark);
    expect(await sessionRoster(lead.ctx, { sessionId: session.id })).toMatchObject([{ relationshipId: worker.relationshipId }]);
    await expect(sessionRoster(outsider.ctx, { sessionId: session.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await records(t.ctx, { personId: worker.personId })).toEqual([]);
    const closed = await changeSession(t.ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
    await changeSession(t.ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
    const { recordIds } = await sealSession(lead.ctx, { sessionId: session.id });
    const [recordId] = recordIds;
    expect(recordId).toBeDefined();
    expect(await records(t.ctx, { recordId: recordId! })).toMatchObject([{ snapshot: { outcome: 'completed', inPersonMinutes: 120 } }]);
    await expect(recordAttendance(lead.ctx, mark)).rejects.toMatchObject({ details: { rule: 'session_not_recordable' } });
    const corrected = await correctRecord(t.ctx, { recordId: recordId!, reason: 'Conteúdo corrigido', programme: 'Manobras acompanhadas' });
    expect(corrected.supersedesId).toBe(recordId);
    expect((await records(t.ctx, { recordId: recordId! }))[0]?.snapshot).toMatchObject({ programme: 'Verificação e prática acompanhada' });
    await expectImmutable(t, learningTrainingRecord);
  });

  it('records a worker signature from paper and gets the technical signature through Documents', async () => {
    const { t, lead, worker, session } = await setup();
    const open = await changeSession(t.ctx, { ...session.plan, sessionId: session.id, state: 'open' });
    await recordAttendance(t.ctx, { sessionId: session.id, sessionDateId: open.plan.dates[0]!.id, rows: [{ relationshipId: worker.relationshipId, mark: { state: 'present' } }] });
    const closed = await changeSession(t.ctx, { ...open.plan, sessionId: session.id, state: 'closed' });
    await changeSession(t.ctx, { ...closed.plan, sessionId: session.id, state: 'held' });
    expect((await learningWorklists(t.ctx, {})).toSeal).toMatchObject([{ id: session.id }]);
    await expect(learningWorklists(lead.ctx, {})).rejects.toMatchObject({ code: 'no_access' });
    const { recordIds: [recordId] } = await sealSession(lead.ctx, { sessionId: session.id });
    const issued = await issueCertificate(t.ctx, { recordId: recordId!, requiredSigners: ['worker', 'technical_responsible'] });
    expect(await learningWorklists(t.ctx, {})).toMatchObject({ toSeal: [], signatures: [{ id: recordId, total: 2 }] });
    const [workerSigner, technicalSigner] = issued.signature.signers;
    const copy = Buffer.from('%PDF-1.4\n% signed certificate\n%%EOF\n').toString('base64');
    const paper = await recordCertificateOnPaper(t.ctx, { recordId: recordId!, signerId: workerSigner!.id, outcome: 'signed', signedDocument: { file: { name: 'signed.pdf', content: copy } } });
    expect(paper).toMatchObject({ complete: false, signers: [{ state: 'signed', onBehalf: { recordedBy: t.ctx.actor.kind === 'user' ? t.ctx.actor.userId : '' } }, { state: 'pending' }] });
    const requestId = technicalSigner!.requestId!;
    const shown = await acceptanceToShow(lead.ctx, { requestId });
    await acceptDocument(lead.ctx, { requestId, contentHash: shown.contentHash, confirmed: true });
    expect(await certificate(t.ctx, { recordId: recordId! })).toMatchObject({ complete: true });
    expect((await learningWorklists(t.ctx, {})).signatures).toEqual([]);
  });

  it('keeps historical imports traceable and explicitly incomplete for inspection', async () => {
    const { t, worker } = await setup();
    const input = { relationshipId: worker.relationshipId, legalEntityId: worker.legalEntityId, reference: 'archive-001', title: 'Treinamento anterior', completedOn: LocalDate.parse('2025-01-30'), importRunId: newId() };
    const record = await expectAuditEvent(t, { action: 'learning.record.imported' }, () => importTrainingRecord(t.ctx, input));
    expect(await records(t.ctx, { recordId: record.id })).toMatchObject([{ source: 'import', snapshot: { incompleteForInspection: true } }]);
    await expect(importTrainingRecord(t.ctx, input)).rejects.toMatchObject({ details: { rule: 'training_record_already_exists' } });
    await expect(issueCertificate(t.ctx, { recordId: record.id })).rejects.toMatchObject({ details: { rule: 'record_has_no_certificate' } });
  });
});
