import { describe, expect, it } from 'vitest';
import playerRoute from '../../../server/api/huvela/ui/learning/player.get';
import { observations, publishScale, saveCompetency, standingOfPerson } from '../../../server/areas/competencies';
import { defaults as competenciesDefaults } from '../../../server/areas/competencies/defaults';
import { defaults as orgDefaults } from '../../../server/areas/org/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { enrol, item, myLearning, publishItemVersion, recordActivity, records, saveItem, startAttempt } from '../../../server/areas/learning';
import { privacy } from '../../../server/areas/learning/privacy';
import { acceptDocument, myAcceptances, storeDocument } from '../../../server/kernel/documents';
import { defaults as documentDefaults } from '../../../server/kernel/documents/defaults';
import { drainOutbox } from '../../../server/kernel/outbox';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { LocalDate } from '../../../server/kernel/time';
import { type TestContext, createTestContext, describeAccessCases, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

const permissions = ['huvela.learning.my_records'] as const;
registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));
registerDefaults('access', accessDefaults);
registerDefaults('documents', documentDefaults);
registerDefaults('org', orgDefaults);
registerDefaults('competencies', competenciesDefaults);
const question = { id: 'priority', prompt: 'What comes first?', options: [{ id: 'check', label: 'Check the plan' }, { id: 'skip', label: 'Skip the plan' }], correct: 'check', feedback: 'Check the plan before starting.' };

async function setup(attempts = 2, t?: TestContext, withCompetency = false) {
  t ??= await createTestContext({ permissions: 'all' });
  const [legalEntityId] = await testLegalEntities(t, 1);
  const start = LocalDate.parse('2026-10-01');
  const manager = t.people.addRelationship({ name: 'Teresa Luz', start, legalEntityId: legalEntityId! });
  const worker = t.people.addRelationship({ name: 'Rui Luz', start, legalEntityId: legalEntityId!, managerId: manager.relationshipId });
  await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.compliance', 'huvela.learning.view'], dataClasses: ['development'] });
  const mine = await t.asUser({ id: 'rui' }, { permissions: [...permissions] });
  const other = await t.asUser({ id: 'teresa' }, { permissions: [...permissions, 'huvela.learning.team'] });
  await linkFor(t, mine, worker.personId);
  await linkFor(t, other, manager.personId);
  const competencyIds = [];
  if (withCompetency) {
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: ['huvela.competencies.view'], dataClasses: ['development', 'employment'] });
    const copy = (text: string) => ({ 'pt-br': text });
    const scale = await publishScale(t.ctx, { family: 'proficiencia', name: copy('Proficiência'), levels: ['Básico', 'Avançado'].map(name => ({ name: copy(name), anchor: copy(`Nível ${name}`) })) });
    const competency = await saveCompetency(t.ctx, { code: 'PLANEJAR', name: copy('Planejar'), kind: 'skill', groupCode: 'technical', scaleVersionId: scale.id });
    competencyIds.push(competency.id);
  }
  const course = await saveItem(t.ctx, { code: 'online', definition: { title: 'Quality online', competencyIds, distanceMinutes: 30, programme: 'Planning', activities: [
    { key: 'reading', kind: 'text', required: true, parameters: { title: 'Read the plan', text: 'Review the work plan.' } },
    { key: 'quiz', kind: 'quiz', required: true, parameters: { title: 'Check your understanding', questions: [question], passMark: 100, attempts } },
  ] } });
  const pinned = await publishItemVersion(t.ctx, { itemId: course.id });
  const row = await enrol(t.ctx, { itemId: course.id, relationshipId: worker.relationshipId });
  return { t, mine, other, worker, row, pinned, input: { enrolmentId: row.id, activityKey: 'quiz' } };
}

describe('Learning player', () => {
  it('resumes the same identified attempt, gives feedback, retries, and records online completion', async () => {
    const { t, mine, worker, row, pinned, input } = await setup(2, undefined, true);
    const before = await standingOfPerson(t.ctx, { personId: worker.personId });
    const reading = { enrolmentId: row.id, activityKey: 'reading' };
    await expect(recordActivity(mine.ctx, { ...reading, action: 'confirm' })).rejects.toMatchObject({ details: { rule: 'learning_activity_not_opened' } });
    await expect(recordActivity(mine.ctx, { ...reading, action: 'open' }, { expectedVersion: 42 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expectAuditEvent(t, { action: 'learning.player.opened' }, () => recordActivity(mine.ctx, { ...reading, action: 'open' }));
    await recordActivity(mine.ctx, { ...reading, action: 'confirm' });
    const first = await expectAuditEvent(t, { action: 'learning.attempt.started' }, () => startAttempt(mine.ctx, input));
    expect(first.questions[0]).not.toHaveProperty('correct');
    const secondDevice = await t.asUser({ id: 'rui' }, { permissions: [...permissions] });
    expect(await item(secondDevice.ctx, { enrolmentId: row.id })).toMatchObject({ player: { itemVersionId: pinned.id, state: 'in_progress', activities: [{ key: 'reading', state: 'completed' }, { key: 'quiz', attempt: { id: first.id } }] } });
    expect(await startAttempt(secondDevice.ctx, input)).toMatchObject({ id: first.id });
    const answer = (attemptId: typeof first.id, choice: string) => ({ ...input, action: 'submit' as const, attemptId, answers: { priority: choice } });
    await expect(recordActivity(mine.ctx, answer(first.id, 'invented'))).rejects.toMatchObject({ code: 'invalid_input' });
    expect(await recordActivity(secondDevice.ctx, answer(first.id, 'skip'))).toMatchObject({ state: 'in_progress', activities: [{ state: 'completed' }, { state: 'retry', attempt: { result: { passed: false, correct: 0, total: 1 } } }] });
    const retry = await startAttempt(mine.ctx, input);
    expect(retry.id).not.toBe(first.id);
    await expectAuditEvent(t, { action: 'learning.record.player_completed' }, () => recordActivity(mine.ctx, answer(retry.id, 'check')));
    expect(await myLearning(mine.ctx, { player: true })).toMatchObject([{ id: row.id, state: 'completed' }]);
    const [record] = await records(t.ctx, { personId: worker.personId });
    expect(record).toMatchObject({ source: 'player', itemVersionId: pinned.id, snapshot: { outcome: 'passed', distanceMinutes: 30 } });
    expect(await records(t.ctx, { recordId: record!.id, inspection: true })).toMatchObject([{ distanceAccess: [
      { activityKey: 'reading' }, { activityKey: 'quiz' }, { activityKey: 'quiz' }, { activityKey: 'quiz' },
    ] }]);
    expect(await records(mine.ctx, { recordId: record!.id, mine: true })).toMatchObject([{ snapshot: { outcome: 'passed' } }]);
    expect(record).not.toHaveProperty('distanceAccess');
    await drainOutbox(t.ctx);
    await drainOutbox(t.ctx);
    expect((await observations(t.ctx, { personId: worker.personId })).observations).toMatchObject([
      { code: 'PLANEJAR', source: 'learning_completed', ref: { kind: 'learning.training_record', id: record!.id } },
    ]);
    expect(await standingOfPerson(t.ctx, { personId: worker.personId })).toEqual(before);
  });

  it('fails a required quiz only when attempts are exhausted', async () => {
    const { mine, input } = await setup(1);
    await recordActivity(mine.ctx, { ...input, activityKey: 'reading', action: 'open' });
    await recordActivity(mine.ctx, { ...input, activityKey: 'reading', action: 'confirm' });
    const run = await startAttempt(mine.ctx, input);
    expect(await recordActivity(mine.ctx, { ...input, action: 'submit', attemptId: run.id, answers: { priority: 'skip' } })).toMatchObject({ state: 'failed' });
    await expect(startAttempt(mine.ctx, input)).rejects.toMatchObject({ details: { rule: 'learning_player_not_active' } });
  });

  it('does not credit a document until its pinned version was acknowledged', async () => {
    const { t, worker } = await setup();
    await ensureDefaults(t.ctx);
    await grantFor(t, t, { capabilities: ['huvela.documents.view', 'huvela.documents.manage'], dataClasses: ['employment'] });
    const mine = await t.asUser({ id: 'rui' }, { permissions: [...permissions, 'huvela.self.use'] });
    const document = await storeDocument(t.ctx, { type: 'other', legalEntityId: worker.legalEntityId, dataClass: 'employment',
      file: { name: 'instructions.pdf', content: Buffer.from('%PDF-1.4\n% Work instructions\n%%EOF\n').toString('base64') },
    });
    const draft = await saveItem(t.ctx, { code: 'document_course', definition: { title: 'Instructions', activities: [
      { key: 'policy', kind: 'document', required: true, parameters: { title: 'Work instructions', documentId: document.id, versionId: document.current!.id } },
    ] } });
    await publishItemVersion(t.ctx, { itemId: draft.id });
    const enrolment = await enrol(t.ctx, { itemId: draft.id, relationshipId: worker.relationshipId });
    const activity = { enrolmentId: enrolment.id, activityKey: 'policy' };
    await recordActivity(mine.ctx, { ...activity, action: 'open' });
    await expect(recordActivity(mine.ctx, { ...activity, action: 'confirm' })).rejects.toMatchObject({ details: { rule: 'learning_document_not_accepted' } });
    const [asked] = (await myAcceptances(mine.ctx, undefined)).pending;
    expect(asked).toMatchObject({ documentId: document.id, versionId: document.current!.id });
    await acceptDocument(mine.ctx, { requestId: asked!.id, contentHash: asked!.contentHash, confirmed: true });
    expect(await recordActivity(mine.ctx, { ...activity, action: 'confirm' })).toMatchObject({ state: 'completed' });
  });

  it.each(['read', 'start', 'change'] as const)('does not let a line manager %s another learner’s attempt', async (action) => {
    const { mine, other, input } = await setup();
    await startAttempt(mine.ctx, input);
    const call = action === 'read'
      ? item(other.ctx, { enrolmentId: input.enrolmentId })
      : action === 'start' ? startAttempt(other.ctx, input) : recordActivity(other.ctx, { ...input, action: 'open' });
    await expect(call).rejects.toMatchObject({ code: 'not_found' });
  });
});

describeAccessCases({
  name: 'GET learning/player', route: playerRoute,
  async arrange(t) {
    const { input } = await setup(2, t);
    return { query: { enrolmentId: input.enrolmentId } };
  },
  anotherOrganization: ({ status }) => { expect([403, 404]).toContain(status); },
});
