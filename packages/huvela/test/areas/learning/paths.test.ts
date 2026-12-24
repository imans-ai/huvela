import { describe, expect, it } from 'vitest';
import { assign, assignmentStatus, enrol, holdings, pathProgress, publishItemVersion, publishPathVersion, recordActivity, saveCertification, saveItem, savePath, suggestions, withdrawAssignment } from '../../../server/areas/learning';
import { newId } from '../../../server/kernel/ids';
import { privacy } from '../../../server/areas/learning/privacy';
import { drainOutbox } from '../../../server/kernel/outbox';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { LocalDate } from '../../../server/kernel/time';
import { createTestContext, expectAuditEvent, grantFor, linkFor, testLegalEntities } from '../../support';

registerProcessingDeclarations(privacy.map(declaration => ({ module: 'learning', declaration })));

describe('Learning Paths', () => {
  it('pins the version, assigns only the first unmet required step and withdraws only its own work', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const worker = t.people.addRelationship({ name: 'Rui Luz', start: LocalDate.parse('2026-10-01'), legalEntityId: legalEntityId! });
    await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.view'], dataClasses: ['development'] });
    const targets = [];
    for (const code of ['one', 'two', 'extra']) {
      const item = await saveItem(t.ctx, { code, definition: { title: code, activities: [{ key: 'main', kind: 'link', required: true }] } });
      await publishItemVersion(t.ctx, { itemId: item.id });
      targets.push({ kind: 'item' as const, id: item.id });
    }
    const draft = await savePath(t.ctx, { code: 'induction', definition: { title: 'Induction', order: 'ordered',
      steps: targets.map((target, index) => ({ key: `step_${index}`, target, required: index !== 2 })) } });
    const base = { relationshipId: worker.relationshipId, origin: 'administrator' as const, originRef: newId() };
    await expect(assign(t.ctx, { ...base, target: { kind: 'path', id: draft.id } })).rejects.toMatchObject({ code: 'domain_rule_violated' });
    const version = await expectAuditEvent(t, { action: 'learning.path.published' }, () => publishPathVersion(t.ctx, { pathId: draft.id }));
    const other = await assign(t.ctx, { ...base, target: targets[0]! });
    const assignment = await assign(t.ctx, { ...base, target: { kind: 'path', id: draft.id }, dueOn: LocalDate.parse('2026-11-01') });
    expect(await assignmentStatus(t.ctx, { originRef: assignment.id })).toMatchObject([{ targetId: targets[0]!.id, overdue: true }]);
    expect(await pathProgress(t.ctx, { assignmentId: assignment.id })).toMatchObject({ versionId: version.id, steps: [
      { state: 'available' }, { state: 'blocked' }, { state: 'optional', overdue: false },
    ] });
    await savePath(t.ctx, { id: draft.id, code: draft.code, definition: { ...version.definition, title: 'New Induction' } });
    await publishPathVersion(t.ctx, { pathId: draft.id });
    expect(await pathProgress(t.ctx, { assignmentId: assignment.id })).toMatchObject({ versionId: version.id, title: 'Induction' });
    await withdrawAssignment(t.ctx, { assignmentId: assignment.id }, { expectedVersion: assignment.version });
    expect(await assignmentStatus(t.ctx, { originRef: assignment.id })).toMatchObject([{ state: 'withdrawn' }]);
    expect(await assignmentStatus(t.ctx, { assignmentId: other.id })).toMatchObject([{ state: 'open' }]);
    const stranger = await t.asUser({ id: 'unrelated-learner' }, { permissions: ['huvela.learning.my_records'] });
    await expect(pathProgress(stranger.ctx, { assignmentId: assignment.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('uses prior completion, leaves certification unsatisfied without a holding and suggests without assigning', async () => {
    const t = await createTestContext({ permissions: 'all' });
    const work = await t.asMachine({ id: 'learning-work', label: 'Learning work' });
    const [legalEntityId] = await testLegalEntities(t, 1);
    const jobId = newId();
    const date = LocalDate.parse('2026-10-01');
    const worker = t.people.addRelationship({ name: 'Rui Luz', start: date, legalEntityId: legalEntityId!, jobId });
    const learner = await t.asUser({ id: 'path-learner' }, { permissions: ['huvela.learning.my_records'] });
    await linkFor(t, learner, worker.personId);
    await grantFor(t, t, { capabilities: ['huvela.learning.manage', 'huvela.learning.view', 'huvela.learning.compliance'], dataClasses: ['development'] });
    const course = await saveItem(t.ctx, { code: 'quality', definition: { title: 'Quality', activities: [
      { key: 'reading', kind: 'text', required: true, parameters: { title: 'Read', text: 'Review the plan.' } },
    ] } });
    await publishItemVersion(t.ctx, { itemId: course.id });
    const en = await enrol(t.ctx, { itemId: course.id, relationshipId: worker.relationshipId });
    await recordActivity(learner.ctx, { enrolmentId: en.id, activityKey: 'reading', action: 'open' });
    await recordActivity(learner.ctx, { enrolmentId: en.id, activityKey: 'reading', action: 'confirm' });
    await drainOutbox(work.ctx);
    const certification = await saveCertification(t.ctx, { code: 'quality_proof', title: 'Quality proof', effectiveFrom: date, validity: { kind: 'none' }, scope: 'person' });
    const draft = await savePath(t.ctx, { code: 'quality', definition: { title: 'Quality path', order: 'free', relevantTo: [{ kind: 'job', id: jobId }], steps: [
      { key: 'read', target: { kind: 'item', id: course.id }, required: true },
      { key: 'proof', target: { kind: 'certification', id: certification.id }, required: true },
    ] } });
    await publishPathVersion(t.ctx, { pathId: draft.id });
    expect(await suggestions(learner.ctx, { personId: worker.personId })).toEqual([{ id: draft.id, kind: 'path', title: 'Quality path', reasons: [{ kind: 'job' }] }]);
    expect(await assignmentStatus(t.ctx, {})).toEqual([]);
    const row = await assign(t.ctx, { relationshipId: worker.relationshipId, target: { kind: 'path', id: draft.id }, originRef: newId(), origin: 'administrator' });
    expect(await assignmentStatus(t.ctx, { originRef: row.id })).toMatchObject([{ targetKind: 'certification', targetId: certification.id }]);
    expect(await pathProgress(learner.ctx, { assignmentId: row.id })).toMatchObject({ state: 'in_progress', steps: [{ state: 'satisfied' }, { state: 'available' }] });
    expect(await holdings(t.ctx, { personId: worker.personId, date })).toEqual([]);
  });
});
