import { expect, it } from 'vitest';
import {
  applyInternally, authoriseRequisitionDirectly, board, careersPreview, confirmIntake, decideRequirementFlags, draftRequisition, intakeQueue,
  internalPostings, myReferrals, openOpening, opening, resolveIntake, submitIntake,
  publishPosting, saveCriteria, savePipelineTemplate, savePostingDraft, saveSettings, unpublishPosting,
} from '../../../server/areas/recruiting';
import { registerInternalEligibility } from '../../../server/areas/recruiting/ports';
import { recruitingPostingVersion } from '../../../server/areas/recruiting/schema';
import { COMMIT_JOB, VALIDATE_JOB, commitRun, getRun, previewRun, registerImportJobs, startRun, validateRun } from '../../../server/kernel/import';
import { LocalDate } from '../../../server/kernel/time';
import { auditEventsOf, expectImmutable, grantFor } from '../../support';
import { operatorsTerms, recruitingWorld } from './world';

it('publishes a reviewed version, shows eligibility exceptions, and records an application without automatically rejecting it', async () => {
  const world = await recruitingWorld();
  const { t, recruiter, operator } = world;
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' }, { expectedVersion: 0 });
  const template = await savePipelineTemplate(t.ctx, { name: 'Interno', stages: [{ kind: 'application', name: 'Inscrição' }, { kind: 'offer', name: 'Proposta' }] });
  const requisition = await draftRequisition(recruiter.ctx, operatorsTerms(world, { hiringManagerPersonId: world.marta.personId }));
  await authoriseRequisitionDirectly(recruiter.ctx, { id: requisition.id });
  const opened = await openOpening(recruiter.ctx, { requisitionId: requisition.id, templateId: template.id });
  await saveCriteria(recruiter.ctx, { id: opened.id, criteria: [{ kind: 'requirement', name: 'Certificado' }] });
  const { criteria } = await opening(recruiter.ctx, { id: opened.id });
  const content = {
    title: 'Líder de turno', description: 'Acompanhar o turno da manhã.', locale: 'pt-br', noticeVersion: 'notice-1',
    items: [{ id: 'certificate', type: 'yes_no' as const, text: { 'pt-br': 'Tem certificado?' }, required: true }],
    rules: [{ item: 'certificate', criterionId: criteria[0]!.id, accepted: ['yes'] }],
  };
  const draft = await savePostingDraft(recruiter.ctx, { openingId: opened.id, audience: 'internal', content });
  await expect(publishPosting(recruiter.ctx, { id: draft.id, confirmations: {} })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  const published = await publishPosting(recruiter.ctx, { id: draft.id, confirmations: draft.checklist });
  await expectImmutable(t, recruitingPostingVersion);
  expect(await careersPreview(recruiter.ctx, {})).toEqual([]);
  const unregister = registerInternalEligibility({ check: async () => ({ status: 'not_eligible', reason: 'Tenure', exceptionPath: 'Contact recruiting' }) });
  try {
    expect(await internalPostings(operator.ctx, {})).toMatchObject([{ versionId: published.versionId, eligibility: { reason: 'Tenure', exceptionPath: 'Contact recruiting' } }]);
    await expect(applyInternally(operator.ctx, { postingVersionId: published.versionId, answers: { certificate: 'no' } })).rejects.toMatchObject({ code: 'domain_rule_violated' });
  }
  finally {
    unregister();
  }
  const result = await applyInternally(operator.ctx, { postingVersionId: published.versionId, answers: { certificate: 'no' } });
  expect(result).toMatchObject({ state: 'active', flags: [{ state: 'open', item: 'certificate' }] });
  expect((await board(recruiter.ctx, { openingId: opened.id })).cards).toMatchObject([{ requirementFlags: [{ requirement: 'Certificado' }] }]);
  await expect(decideRequirementFlags(operator.ctx, { candidacyId: result.id, flagIds: [result.flags[0]!.id], decision: 'overridden' })).rejects.toMatchObject({ code: 'no_permission' });
  await decideRequirementFlags(recruiter.ctx, { candidacyId: result.id, flagIds: [result.flags[0]!.id], decision: 'overridden' });
  expect((await auditEventsOf(t)).filter(event => event.action === 'recruiting.posting.published')).toHaveLength(1);
  await savePostingDraft(recruiter.ctx, { id: draft.id, openingId: opened.id, audience: 'internal', content: { ...content, title: 'Novo título' } });
  expect(await internalPostings(operator.ctx, {})).toMatchObject([{ title: content.title }]);
  const referral = await submitIntake(operator.ctx, { channel: 'referral', postingVersionId: published.versionId, agreed: true, name: 'Téo Exemplo', email: 'teo@example.test' });
  expect(await myReferrals(operator.ctx, {})).toMatchObject([{ id: referral.id, status: 'received' }]);
  expect(await myReferrals(world.manager.ctx, {})).toEqual([]);
  expect(await intakeQueue(recruiter.ctx, {})).toMatchObject([{ id: referral.id, name: 'Téo Exemplo' }]);
  await confirmIntake(recruiter.ctx, { id: referral.id }, { expectedVersion: referral.version });
  expect(await resolveIntake(recruiter.ctx, { id: referral.id, personId: world.bia.personId })).toMatchObject({ state: 'accepted', candidacyId: expect.any(String) });
  expect(await myReferrals(operator.ctx, {})).toMatchObject([{ id: referral.id, status: 'in_process' }]);
  await unpublishPosting(recruiter.ctx, { id: draft.id });
  expect(await internalPostings(operator.ctx, {})).toEqual([]);

  await grantFor(t, t, { capabilities: ['huvela.import.prepare', 'huvela.import.commit', 'huvela.recruiting.manage'], dataClasses: ['recruitment'] });
  registerImportJobs({ clock: t.clock });
  const file = { name: 'recruiting.applications.csv', content: Buffer.from(`Opening [opening_number],Name [name],Email [email],Phone [phone]\n${opened.number},Luz Exemplo,luz@example.test,`).toString('base64') };
  const started = await startRun(t.ctx, { files: [file], mode: 'changes', cutoverDate: LocalDate.parse('2026-01-01') });
  await validateRun(t.ctx, { runId: started.id }, { expectedVersion: started.version });
  await t.jobs.run({ name: VALIDATE_JOB });
  const validated = await getRun(t.ctx, { runId: started.id });
  const preview = await previewRun(t.ctx, { runId: started.id });
  expect(preview.rows).toMatchObject([{ action: 'create', issues: [] }]);
  expect(validated).toMatchObject({ state: 'validated', counts: { create: 1, errors: 0 } });
  await commitRun(t.ctx, { runId: started.id }, { expectedVersion: validated.version });
  await t.jobs.run({ name: COMMIT_JOB });
  expect(await getRun(t.ctx, { runId: started.id })).toMatchObject({ state: 'committed' });
  expect(await intakeQueue(recruiter.ctx, {})).toMatchObject([{ channel: 'import' }]);
});
