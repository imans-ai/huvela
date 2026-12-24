import { describe, expect, it } from 'vitest';
import evaluationRoute from '../../../server/api/huvela/ui/recruiting/candidacies/[id]/evaluation.get';
import calendarRoute from '../../../server/api/huvela/ui/recruiting/interviews/[id]/calendar.get';
import myInterviewsRoute from '../../../server/api/huvela/ui/recruiting/interviews/mine.get';
import scorecardRoute from '../../../server/api/huvela/ui/recruiting/scorecards/[id].get';
import myScorecardsRoute from '../../../server/api/huvela/ui/recruiting/scorecards/mine.get';
import { exportRequest, openRequest } from '../../../server/areas/governance';
import { orgChoices, saveJob, saveUnit } from '../../../server/areas/org';
import {
  addCandidacy, authoriseRequisitionDirectly, bindInterviewKit, changeTeam, closeRound, decide, draftRequisition, evaluationOf, moveCandidacy, myScorecards, openOpening,
  assessmentsOf, configureAssessmentProvider, opening, publicationChecklist, recordAssessment, requestScorecards, saveCriteria, saveDecisionRight, saveInterviewKit, savePipelineTemplate, saveScorecardDraft, saveSettings, scheduleInterview, scorecardForm, submitScorecard,
} from '../../../server/areas/recruiting';
import { privacy as recruitingPrivacy } from '../../../server/areas/recruiting/privacy';
import { registerAssessmentProvider } from '../../../server/areas/recruiting/ports';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import type { Id } from '../../../server/kernel/ids';
import { registerProcessingDeclarations } from '../../../server/kernel/privacy';
import { Duration } from '../../../server/kernel/quantities';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { Instant, TimeZone } from '../../../server/kernel/time';
import { type TestContext, describeAccessCases, expectAuditEvent, testLegalEntities } from '../../support';
import { START, operatorsTerms, recruitingWorld } from './world';

const stages = [
  { kind: 'application', name: 'Application' },
  { kind: 'interview', name: 'Interview' },
  { kind: 'decision', name: 'Decision' },
  { kind: 'offer', name: 'Offer' },
] as const;

registerProcessingDeclarations(recruitingPrivacy.map(declaration => ({ module: 'recruiting', declaration })));

async function publishKit(t: TestContext, legalEntityId: Id, input: Parameters<typeof saveInterviewKit>[1], version?: number) {
  const { pack, checklistVersion } = await publicationChecklist(t.ctx, { legalEntityId });
  return saveInterviewKit(t.ctx, { ...input, checklist: { legalEntityId, pack, checklistVersion } }, { expectedVersion: version });
}

async function evaluation() {
  const world = await recruitingWorld();
  const { t, recruiter, marta, joao } = world;
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' });
  const template = await savePipelineTemplate(t.ctx, { name: 'Selection', stages });
  const requisition = await draftRequisition(recruiter.ctx, operatorsTerms(world, { hiringManagerPersonId: marta.personId }));
  await authoriseRequisitionDirectly(recruiter.ctx, { id: requisition.id });
  const opened = await openOpening(recruiter.ctx, {
    requisitionId: requisition.id, templateId: template.id, members: [{ personId: joao.personId, role: 'interviewer', lead: false }],
  });
  const detail = await opening(recruiter.ctx, { id: opened.id });
  const candidate = await addCandidacy(recruiter.ctx, { openingId: opened.id, personId: world.bia.personId });
  const interview = detail.stages.find(stage => stage.kind === 'interview')!;
  const decision = detail.stages.find(stage => stage.kind === 'decision')!;
  const moved = await moveCandidacy(recruiter.ctx, { id: candidate.id, stageId: interview.id }, { expectedVersion: candidate.version });
  const kit = await expectAuditEvent(t, { action: 'recruiting.publication_checklist.confirmed' }, () => publishKit(recruiter, world.le, {
    name: 'Production interview', locale: 'en', guidance: 'Private kit guidance', questions: [{ kind: 'rating', text: 'How safely did they work?', anchors: '1: unsafe; 4: identifies and addresses hazards.' }],
  }));
  const criteria = await saveCriteria(recruiter.ctx, { id: opened.id, criteria: [{ name: 'Safety evidence', kind: 'assessed' }] }, { expectedVersion: detail.version });
  const criterion = (await opening(recruiter.ctx, { id: opened.id })).criteria[0]!;
  const binding = { id: opened.id, stageId: interview.id, kitVersionId: kit.versionId, criteria: [{ questionId: 'q_1', criterionId: criterion.id }] };
  await expect(bindInterviewKit(recruiter.ctx, { ...binding, criteria: [] }, { expectedVersion: criteria.version })).rejects.toMatchObject({ details: { rule: 'kit_criteria_invalid' } });
  await expect(bindInterviewKit(recruiter.ctx, { ...binding, criteria: [{ questionId: 'q_1', criterionId: interview.id }] }, { expectedVersion: criteria.version })).rejects.toMatchObject({ details: { rule: 'kit_criterion_not_active' } });
  await expectAuditEvent(t, { action: 'recruiting.opening.stage_kit_bound' }, () => bindInterviewKit(recruiter.ctx, binding, { expectedVersion: criteria.version }));
  const input = { candidacyId: candidate.id };
  const round = await expectAuditEvent(t, { action: 'recruiting.evaluation_round.opened' }, () => requestScorecards(recruiter.ctx, {
    ...input, kitId: kit.id, evaluatorPersonIds: [joao.personId, marta.personId],
  }));
  return { ...world, input, moved, decision, binding, kit, criterion, openingId: opened.id, offer: detail.stages.find(stage => stage.kind === 'offer')!, round, first: round.requested[0]!.id, second: round.requested[1]!.id };
}

describe('recruiting evaluation', () => {
  it('requires the applicable pack checklist and distinguishes interim Brazil confirmation', async () => {
    const { t, le } = await recruitingWorld();
    const { id: legalEntityId } = await createLegalEntity(t.ctx, {
      country: 'BR', taxId: cnpjOf(fictionalCnpjRoot('evaluation'), 1), legalName: 'Alfa Entrevistas Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo'),
    });
    const fixture = { name: 'Interim confirmation', questions: [{ kind: 'rating', text: 'What evidence was provided?', anchors: '1: none; 4: verified.' }] } as const;
    await expect(saveInterviewKit(t.ctx, fixture)).rejects.toMatchObject({ details: { rule: 'publication_checklist_required' } });
    const { pack, checklistVersion } = await publicationChecklist(t.ctx, { legalEntityId: le });
    await expect(saveInterviewKit(t.ctx, { ...fixture, checklist: { legalEntityId, pack, checklistVersion } })).rejects.toMatchObject({ details: { rule: 'publication_checklist_changed' } });
    expect(await publishKit(t, legalEntityId, fixture)).toMatchObject({ publication: { pack: 'br', status: 'specialist_validation_pending' } });
    const provider = { legalEntityId, provider: 'manual', enabled: true } as const;
    await expect(configureAssessmentProvider(t.ctx, provider)).rejects.toMatchObject({ details: { rule: 'assessment_classification_required' } });
    await expect(configureAssessmentProvider(t.ctx, { ...provider, classification: { kind: 'psychological_test', reference: 'Fictional SATEPSI reference' } })).rejects.toMatchObject({ details: { rule: 'assessment_professional_required' } });
    await expectAuditEvent(t, { action: 'recruiting.assessment_provider.configured' }, () => configureAssessmentProvider(t.ctx, { ...provider, classification: { kind: 'not_psychological_test', reference: 'Fictional classification record' } }));
  });

  it('keeps an external provider’s operational status and discards extra fields', async () => {
    const w = await evaluation();
    const provider = 'fictional_provider';
    const unregister = registerAssessmentProvider({ code: provider, result: async () => ({ status: 'requested', score: 8, recommendation: 'pass' }) });
    try {
      const id = w.input.candidacyId;
      await expect(recordAssessment(w.recruiter.ctx, { id, provider, reference: 'fictional-reference' })).rejects.toMatchObject({ details: { rule: 'assessment_provider_disabled' } });
      await configureAssessmentProvider(w.t.ctx, { legalEntityId: w.le, provider, enabled: true });
      const recorded = await expectAuditEvent(w.t, { action: 'recruiting.assessment.recorded' }, () => recordAssessment(w.recruiter.ctx, { id, provider, reference: 'fictional-reference' }));
      expect(recorded).toEqual({ id: expect.any(String), status: 'requested', documentId: null });
      expect(await assessmentsOf(w.recruiter.ctx, { id })).toEqual([{ ...recorded, at: expect.any(String), provider }]);
      await expect(assessmentsOf(w.manager.ctx, { id })).rejects.toMatchObject({ code: 'not_found' });
    }
    finally {
      unregister();
    }
  });

  it('pins the kit and criterion projection and exports only the subject’s submitted scorecards through Governance', async () => {
    const w = await evaluation();
    const kit = await publishKit(w.recruiter, w.le, {
      id: w.kit.id, name: w.kit.name, locale: 'en', questions: [{ id: 'q_1', kind: 'rating', text: 'Revised question', anchors: 'Revised anchors' }],
    }, w.kit.version);
    const current = await opening(w.recruiter.ctx, { id: w.openingId });
    const changed = await saveCriteria(w.recruiter.ctx, { id: w.openingId, criteria: [{ id: w.criterion.id, name: 'Revised criterion', kind: 'assessed' }] }, { expectedVersion: current.version });
    await bindInterviewKit(w.recruiter.ctx, { ...w.binding, kitVersionId: kit.versionId }, { expectedVersion: changed.version });
    expect(await scorecardForm(w.operator.ctx, { id: w.first })).toMatchObject({ kit: { questions: [{ text: 'How safely did they work?', criterion: { name: 'Safety evidence' } }] } });
    await submitScorecard(w.operator.ctx, { id: w.first, answers: { q_1: 3, recommendation: 'yes', comment: 'Evidence for this candidate' } });
    await saveScorecardDraft(w.manager.ctx, { id: w.second, answers: { comment: 'Private draft' }, draftVersion: 0 });
    const other = await addCandidacy(w.recruiter.ctx, { openingId: w.openingId, personId: w.lia.personId });
    const otherRound = await requestScorecards(w.recruiter.ctx, { candidacyId: other.id, stageId: w.binding.stageId, evaluatorPersonIds: [w.joao.personId] });
    await submitScorecard(w.operator.ctx, { id: otherRound.requested[0]!.id, answers: { q_1: 4, recommendation: 'strong_yes', comment: 'Different candidate' } });
    const request = await openRequest(w.t.ctx, { personId: w.bia.personId, legalEntityId: w.le, right: 'access', channel: 'email' });
    const result = await exportRequest(w.t.ctx, { id: request.id }, { expectedVersion: request.version });
    const selection = result.export.activities.find(activity => activity.activity === 'recruiting.selection')?.data;
    expect(selection).toMatchObject([{ id: w.input.candidacyId, evaluation: {
      scorecards: [{ evaluatorRole: 'interviewer', recommendation: 'yes', comment: 'Evidence for this candidate', ratings: [{ text: 'How safely did they work?', value: 3 }] }],
      withheld: expect.arrayContaining([expect.objectContaining({ category: 'kit_guidance' }), expect.objectContaining({ category: 'answer_keys' })]),
    } }]);
    for (const hidden of ['Different candidate', 'Private draft', 'Private kit guidance', 'identifies and addresses hazards', w.joao.personId, w.marta.personId]) {
      expect(JSON.stringify(selection)).not.toContain(hidden);
    }
  });
  it('requires concurrence under the recorded Opening policy before moving to offer', async () => {
    const w = await evaluation();
    const version = (await opening(w.recruiter.ctx, { id: w.openingId })).version;
    const policy = { id: w.openingId, decisionRight: 'both' as const };
    await expectAuditEvent(w.t, { action: 'recruiting.opening.decision_right_changed' }, () => saveDecisionRight(w.recruiter.ctx, policy, { expectedVersion: version }));
    await expect(saveDecisionRight(w.recruiter.ctx, policy, { expectedVersion: version })).rejects.toMatchObject({ code: 'version_conflict' });
    const id = w.input.candidacyId;
    const moved = await moveCandidacy(w.recruiter.ctx, { id, stageId: w.decision.id }, { expectedVersion: w.moved.version });
    const advance = { candidacyId: id, outcome: 'advance_to_offer' as const, rationale: 'Met the criterion.' };
    const toOffer = () => moveCandidacy(w.recruiter.ctx, { id, stageId: w.offer.id }, { expectedVersion: moved.version });
    expect(await decide(w.manager.ctx, advance)).toMatchObject({ status: { state: 'awaiting_other' } });
    await expect(toOffer()).rejects.toMatchObject({ details: { rule: 'offer_needs_decision' } });
    expect(await decide(w.recruiter.ctx, { ...advance, outcome: 'reject' })).toMatchObject({ status: { state: 'split' } });
    expect(await evaluationOf(w.manager.ctx, w.input)).toMatchObject({ decisionRight: 'both', decision: { state: 'split' } });
    await expect(toOffer()).rejects.toMatchObject({ details: { rule: 'offer_needs_decision' } });
    expect(await decide(w.recruiter.ctx, advance)).toMatchObject({ status: { state: 'decided', outcome: 'advance_to_offer' } });
    await toOffer();
  });

  it('requires a management conflict note, bars self-decision, and will not let one person fill both capacities', async () => {
    const w = await evaluation();
    const directReport = await addCandidacy(w.recruiter.ctx, { openingId: w.openingId, personId: w.joao.personId, stageId: w.decision.id });
    const input = { candidacyId: directReport.id, outcome: 'hold' as const };
    await expect(decide(w.manager.ctx, input)).rejects.toMatchObject({ details: { rule: 'conflict_note_required' } });
    expect(await decide(w.manager.ctx, { ...input, conflictNote: 'I currently manage the candidate.' })).toMatchObject({ status: { state: 'decided' } });
    const detail = await opening(w.recruiter.ctx, { id: w.openingId });
    const policy = await saveDecisionRight(w.recruiter.ctx, { id: w.openingId, decisionRight: 'lead_recruiter' }, { expectedVersion: detail.version });
    expect(await evaluationOf(w.manager.ctx, input)).toMatchObject({ decideAs: null, decision: { state: 'pending' } });
    await expect(decide(w.manager.ctx, input)).rejects.toMatchObject({ details: { rule: 'no_decision_right' } });
    expect(await decide(w.recruiter.ctx, input)).toMatchObject({ status: { state: 'decided' } });
    const both = await saveDecisionRight(w.recruiter.ctx, { id: w.openingId, decisionRight: 'both' }, { expectedVersion: policy.version });
    await decide(w.manager.ctx, { ...input, conflictNote: 'I currently manage the candidate.' });
    await changeTeam(w.recruiter.ctx, { id: w.openingId, members: [
      { personId: w.marta.personId, role: 'recruiter', lead: true },
      { personId: w.joao.personId, role: 'hiring_manager', lead: false },
    ] }, { expectedVersion: both.version });
    expect(await evaluationOf(w.manager.ctx, input)).toMatchObject({ decideAs: null, decision: { state: 'awaiting_other' } });
    await expect(decide(w.manager.ctx, input)).rejects.toMatchObject({ details: { rule: 'no_decision_right' } });
    // Access deliberately hides a Candidacy from its selected person even when they are on the team.
    await expect(decide(w.operator.ctx, input)).rejects.toMatchObject({ code: 'not_found' });
  });

  it('resumes a private, versioned draft and releases content only after independent submissions', async () => {
    const w = await evaluation();
    const answers = { q_1: 3, recommendation: 'yes' };
    expect((await myScorecards(w.operator.ctx, {})).map(item => item.id)).toEqual([w.first]);
    await saveScorecardDraft(w.operator.ctx, { id: w.first, answers, draftVersion: 0 });
    expect((await scorecardForm(w.operator.ctx, { id: w.first })).draft).toEqual({ answers, version: 1 });
    await expect(saveScorecardDraft(w.operator.ctx, { id: w.first, answers, draftVersion: 0 })).rejects.toMatchObject({ code: 'version_conflict' });
    await expect(submitScorecard(w.operator.ctx, { id: w.second, answers })).rejects.toMatchObject({ code: 'not_found' });
    await expectAuditEvent(w.t, { action: 'recruiting.scorecard.submitted' }, () => submitScorecard(w.operator.ctx, { id: w.first, answers }));
    const hidden = await evaluationOf(w.manager.ctx, w.input);
    expect(hidden.rounds[0]?.state).toBe('open');
    expect(hidden.rounds[0]?.scorecards.some(item => item.id === w.first && item.content !== null)).toBe(false);
    await expectAuditEvent(w.t, { action: 'recruiting.scorecard.recorded_on_behalf' }, () => submitScorecard(w.recruiter.ctx, {
      id: w.second, answers: { q_1: 4, recommendation: 'strong_yes' }, onBehalf: { means: 'paper', note: 'Recorded from the signed form.' },
    }));
    const released = await evaluationOf(w.operator.ctx, w.input);
    expect(released.rounds[0]?.state).toBe('released');
    expect(released.rounds[0]?.scorecards.find(item => item.id === w.second)?.content).toMatchObject({ recommendation: 'strong_yes', onBehalf: { means: 'paper' } });
    await expect(submitScorecard(w.operator.ctx, { id: w.first, answers })).rejects.toMatchObject({ details: { rule: 'scorecard_submitted' } });
  });

  it('lets the lead waive missing scorecards and only the decision-right holder decide', async () => {
    const w = await evaluation();
    await submitScorecard(w.operator.ctx, { id: w.first, answers: { q_1: 3, recommendation: 'yes' } });
    const detail = await evaluationOf(w.recruiter.ctx, w.input);
    const close = { id: w.round.roundId, reason: 'The second evaluator was unavailable.' };
    const options = { expectedVersion: detail.rounds[0]!.version };
    await expect(closeRound(w.operator.ctx, close, options)).rejects.toMatchObject({ details: { rule: 'lead_recruiter_only' } });
    expect(await closeRound(w.recruiter.ctx, close, options)).toMatchObject({ released: true, waived: 1 });
    const id = w.input.candidacyId;
    await moveCandidacy(w.recruiter.ctx, { id, stageId: w.decision.id }, { expectedVersion: w.moved.version });
    const decision = { ...w.input, outcome: 'advance_to_offer' as const, rationale: 'The evidence met the selection criteria.' };
    await expect(decide(w.operator.ctx, decision)).rejects.toMatchObject({ details: { rule: 'no_decision_right' } });
    await expectAuditEvent(w.t, { action: 'recruiting.decision.recorded' }, () => decide(w.manager.ctx, decision));
    expect((await evaluationOf(w.manager.ctx, w.input)).decision).toMatchObject({ state: 'decided', outcome: 'advance_to_offer' });
  });
});

async function arrange(t: TestContext, subject?: { legalEntityId: Id; personId: Id }, subjectIsEvaluator = false) {
  await ensureDefaults(t.ctx);
  const entity = subject?.legalEntityId ?? (await testLegalEntities(t, 1))[0]!;
  const root = (await orgChoices(t.ctx, {})).units.find(unit => unit.parentId === null)
    ?? await saveUnit(t.ctx, { name: 'Matrix organization', parentId: null, typeCode: 'company', validFrom: START });
  const unit = await saveUnit(t.ctx, { name: 'Matrix unit', parentId: root.id, typeCode: 'department', validFrom: START });
  const job = await saveJob(t.ctx, { code: 'EVALUATION', title: 'Production', validFrom: START });
  const evaluator = (subjectIsEvaluator ? subject?.personId : undefined) ?? t.people.addRelationship({ name: 'Eva Test', legalEntityId: entity, start: START }).personId;
  const candidate = (subjectIsEvaluator ? undefined : subject?.personId) ?? t.people.addRelationship({ name: 'Candidate Test', legalEntityId: entity, start: START }).personId;
  const recruiter = t.people.addRelationship({ name: 'Recruiter Test', legalEntityId: entity, start: START });
  const hiringManager = t.people.addRelationship({ name: 'Hiring Manager Test', legalEntityId: entity, start: START });
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' });
  const requisition = await draftRequisition(t.ctx, {
    title: 'Production interview', legalEntityId: entity, unitId: unit.id, jobId: job.id, kind: 'new', slots: 1, hiringManagerPersonId: hiringManager.personId,
  });
  await authoriseRequisitionDirectly(t.ctx, { id: requisition.id });
  const template = await savePipelineTemplate(t.ctx, { name: 'Selection', stages });
  const opened = await openOpening(t.ctx, { requisitionId: requisition.id, templateId: template.id, members: [
    { personId: recruiter.personId, role: 'recruiter', lead: true }, { personId: evaluator, role: 'interviewer', lead: false },
  ] });
  const added = await addCandidacy(t.ctx, { openingId: opened.id, personId: candidate });
  const interview = await scheduleInterview(t.ctx, {
    candidacyId: added.id, startsAt: Instant.plus(t.ctx.clock.now(), Duration.hours(24)), timeZone: 'UTC', durationMinutes: 30, mode: 'phone', interviewerPersonIds: [evaluator],
  });
  const kit = await publishKit(t, entity, { name: 'Matrix kit', locale: 'en', questions: [{ kind: 'rating', text: 'What evidence was provided?', anchors: '1: none; 4: verified evidence.' }] });
  const detail = await opening(t.ctx, { id: opened.id });
  const saved = await saveCriteria(t.ctx, { id: opened.id, criteria: [{ name: 'Evidence', kind: 'assessed' }] }, { expectedVersion: detail.version });
  const criterion = (await opening(t.ctx, { id: opened.id })).criteria[0]!;
  await bindInterviewKit(t.ctx, { id: opened.id, stageId: detail.stages[0]!.id, kitVersionId: kit.versionId, criteria: [{ questionId: 'q_1', criterionId: criterion.id }] }, { expectedVersion: saved.version });
  const round = await requestScorecards(t.ctx, { candidacyId: added.id, kitId: kit.id, interviewId: interview.id, evaluatorPersonIds: [evaluator] });
  return { candidacyId: added.id, interviewId: interview.id, scorecardId: round.requested[0]!.id };
}

for (const { route, name, field } of [
  { route: evaluationRoute, name: 'candidacies/[id]/evaluation', field: 'candidacyId' },
  { route: calendarRoute, name: 'interviews/[id]/calendar', field: 'interviewId' },
] as const) {
  describeAccessCases({
    name: `GET recruiting/${name}`,
    route,
    arrange: async t => ({ params: { id: (await arrange(t))[field] } }),
    population: {
      capability: 'huvela.recruiting.view',
      arrange: async (t, subject) => {
        const record = await arrange(t, subject);
        return { request: { params: { id: record[field] } }, markers: [record[field]] };
      },
    },
  });
}

describeAccessCases({
  name: 'GET recruiting/scorecards/[id]',
  route: scorecardRoute,
  arrange: async t => ({ params: { id: (await arrange(t)).scorecardId } }),
  selfOnly: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const record = await arrange(t, subject, true);
      return { request: { params: { id: record.scorecardId } }, markers: [record.scorecardId] };
    },
  },
});

for (const { route, name } of [
  { route: myInterviewsRoute, name: 'interviews' }, { route: myScorecardsRoute, name: 'scorecards' },
]) {
  describeAccessCases({
    name: `GET recruiting/${name}/mine`, route,
    arrange: async (t) => {
      await arrange(t);
      return {};
    },
    anotherOrganization: response => expect(response).toMatchObject({ status: 200, body: [] }),
    selfOnly: {
      capability: 'huvela.recruiting.view', expect: 'absent',
      arrange: async (t, subject) => {
        const record = await arrange(t, subject, true);
        return { request: {}, markers: [record.candidacyId] };
      },
    },
  });
}
