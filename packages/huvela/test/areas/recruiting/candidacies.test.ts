/**
 * Operation groups `candidacies`, `talent` and `messages` of the `recruiting` area through the
 * area's entry point (ADR 0071 to ADR 0073): a recruiter without any people capability adds a
 * candidate after the duplicate proposals; moves, closes with a reason class, reopens, withdrawals
 * and the past hire; notes by visibility; Messages and "not informed"; the selection record's
 * instance per Candidacy, its export and erase; the hiring team reaches only its Openings'
 * Candidacies, in its role; confidential Openings; typed errors, audit events and version
 * conflicts; the access cases of the candidate record.
 */
import { and, eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import {
  addCandidacy, addNote, authoriseRequisitionDirectly, board, candidacy, candidacyList, candidateDuplicates, closeCandidacy, draftRequisition, markCannotBeInformed,
  diversityFunnel, messagesOf, moveCandidacy, myCandidacies, notInformed, openOpening, openingFunnel, personHistory, prepareMessage, reasonsReport, recordMessageSent, recordPastHire, recordWithdrawal, reopenCandidacy, requisitionAgeing, sourceReport, timeToFill, workload,
  recordCorrection, recordEligibilityDeclaration, recordReconsideration, retractNote, saveMessageTemplate, savePipelineTemplate, saveProfile, saveSettings, selectionRecord, setTags, talentProfile, toReview,
} from '../../../server/areas/recruiting';
import { registerRehireAdvice } from '../../../server/areas/recruiting/ports';
import { readRehireAdvice } from '../../../server/areas/journeys';
import { privacy as recruitingPrivacy } from '../../../server/areas/recruiting/privacy';
import { recruitingCandidacy } from '../../../server/areas/recruiting/schema';
import { orgChoices, saveJob, saveUnit } from '../../../server/areas/org';
import { createPerson } from '../../../server/areas/people';
import { underDisposal } from '../../../server/kernel/audit';
import { createProfile, grantAccess } from '../../../server/kernel/access';
import { HuvelaError } from '../../../server/kernel/errors';
import { type CommandContext, defineCommand, defineQuery } from '../../../server/kernel/http';
import type { Id } from '../../../server/kernel/ids';
import { registerProcessingDeclarations, retentionStateOf } from '../../../server/kernel/privacy';
import { runDue } from '../../../server/kernel/scheduler';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { Duration } from '../../../server/kernel/quantities';
import { LocalDate, manualClock } from '../../../server/kernel/time';
import candidacyRoute from '../../../server/api/huvela/ui/recruiting/candidacies/[id].get';
import selectionRoute from '../../../server/api/huvela/ui/recruiting/candidacies/[id]/selection-record.get';
import { TEST_NOW, type TestContext, accessAdministrator, auditEventsOf, describeAccessCases, expectAuditEvent, grantFor, recordTestAuditEvent, testLegalEntities } from '../../support';
import { type RecruitingWorld, START, operatorsTerms, recruitingWorld } from './world';

registerProcessingDeclarations(recruitingPrivacy.map(declaration => ({ module: 'recruiting', declaration })));

const failure = async (promise: Promise<unknown>) => {
  try {
    await promise;
  }
  catch (error) {
    if (error instanceof HuvelaError) return { code: error.code, rule: (error.details as { rule?: string } | undefined)?.rule };
    throw error;
  }
  throw new Error('expected a refusal');
};

const STAGES = [
  { kind: 'application' as const, name: 'Inscrição' },
  { kind: 'screening' as const, name: 'Triagem' },
  { kind: 'interview' as const, name: 'Entrevista' },
  { kind: 'decision' as const, name: 'Decisão' },
  { kind: 'offer' as const, name: 'Proposta' },
];

/** An open Opening on the line, run by Rui (lead recruiter), with Marta as hiring manager and João as interviewer. */
async function opened(world: RecruitingWorld, overrides: { confidential?: boolean; identityHiddenUntil?: 'interview'; affirmative?: boolean; unitId?: Id; hiringManager?: Id; slots?: number; by?: TestContext } = {}) {
  await saveSettings(world.t.ctx, { requisitionApproval: 'not_required' }, { expectedVersion: 0 }).catch(() => null);
  const template = await savePipelineTemplate(world.t.ctx, { name: `Operacional ${Math.random()}`, stages: STAGES });
  const by = overrides.by ?? world.recruiter;
  const draft = await draftRequisition(by.ctx, operatorsTerms(world, {
    hiringManagerPersonId: overrides.hiringManager ?? world.marta.personId,
    ...(overrides.unitId ? { unitId: overrides.unitId } : {}),
    ...(overrides.slots ? { slots: overrides.slots } : {}),
  }));
  await authoriseRequisitionDirectly(by.ctx, { id: draft.id });
  const lead = overrides.by ? [{ personId: world.rui.personId, role: 'recruiter' as const, lead: true }] : [];
  const result = await openOpening(by.ctx, {
    requisitionId: draft.id,
    templateId: template.id,
    confidential: overrides.confidential ?? false,
    identityHiddenUntil: overrides.identityHiddenUntil,
    ...(overrides.affirmative ? { affirmativeMode: 'preferential', targetGroups: ['accessibility'] } : {}),
    members: [...lead, { personId: world.joao.personId, role: 'interviewer' as const, lead: false }],
  });
  const detail = await board(world.t.ctx, { openingId: result.id });
  const stage = (kind: string) => detail.stages.find(item => item.kind === kind)!.id;
  return { id: result.id, requisitionId: draft.id, stage };
}

let people = 0;

/** Adds a new candidate as Rui, and teaches the test's people port their name. */
async function candidate(world: RecruitingWorld, openingId: Id, name?: string, by: TestContext = world.recruiter) {
  people += 1;
  const legalName = name ?? `Candidata Exemplo ${people}`;
  const added = await addCandidacy(by.ctx, { openingId, person: { legalName, email: `candidata.${people}@pessoal.example` }, origin: 'applied' });
  world.t.people.addPerson({ personId: added.personId, name: legalName });
  return added;
}

/** The id of a close reason, as the recruiter's board offers it. */
async function reasonId(world: RecruitingWorld, openingId: Id, code: string): Promise<Id> {
  const detail = await board(world.recruiter.ctx, { openingId });
  return detail.closeReasons.find(item => item.code === code)!.id;
}

describe('adding a candidate', () => {
  it('shows Rehire Advice only to the recruiter without changing candidacy eligibility', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    const warning = { warning: 'review_advised' as const, expiresOn: LocalDate.parse('2028-11-14') };
    registerRehireAdvice(async (_ctx, { personId }) => personId === added.personId ? warning : null);
    try {
      expect(await candidacy(world.recruiter.ctx, { id: added.id })).toMatchObject({ state: 'active', rehireAdvice: warning });
      expect(await candidacy(world.manager.ctx, { id: added.id })).toMatchObject({ viewerRole: 'hiring_manager', rehireAdvice: null });
    }
    finally {
      registerRehireAdvice(readRehireAdvice);
    }
  });
  it('records protected declarations and selection-rights history without changing the submission', async () => {
    const world = await recruitingWorld();
    await grantFor(world.t, world.recruiter, { capabilities: ['huvela.recruiting.view', 'huvela.recruiting.manage'], dataClasses: ['recruitment', 'protected'] });
    const opening = await opened(world, { affirmative: true });
    const added = await candidate(world, opening.id);
    await expect(recordEligibilityDeclaration(world.recruiter.ctx, { id: added.id, targetGroup: 'unknown', declared: true, means: 'phone' })).rejects.toMatchObject({ code: 'invalid_input' });
    await expectAuditEvent(world.t, { action: 'recruiting.candidacy.declaration_recorded' }, () => recordEligibilityDeclaration(world.recruiter.ctx, { id: added.id, targetGroup: 'accessibility', declared: true, means: 'phone' }));
    await recordCorrection(world.recruiter.ctx, { id: added.id, description: 'Corrigiu o ano de conclusão', means: 'phone' });
    const reject = (await board(world.recruiter.ctx, { openingId: opening.id })).closeReasons.find(reason => reason.outcome === 'rejected' && !reason.requiresNote)!;
    const closed = await closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: reject.id }, { expectedVersion: added.version });
    const review = { id: added.id, requestedAt: TEST_NOW, grounds: 'Informação corrigida', means: 'phone', outcome: 'reopened' as const, rationale: 'Revisão aceita' };
    await expect(recordReconsideration(world.recruiter.ctx, review, { expectedVersion: closed.version })).rejects.toMatchObject({ code: 'no_access' });
    await recordReconsideration(world.t.ctx, review, { expectedVersion: closed.version });
    expect((await candidacy(world.recruiter.ctx, { id: added.id })).state).toBe('active');
    expect(await selectionRecord(world.recruiter.ctx, { id: added.id })).toEqual(expect.arrayContaining([
      expect.objectContaining({ kind: 'declaration', protectedDetails: { declared: true, targetGroup: 'accessibility', means: 'phone' } }),
      expect.objectContaining({ kind: 'correction' }), expect.objectContaining({ kind: 'reconsideration' }),
    ]));
    await expect(selectionRecord(world.manager.ctx, { id: added.id })).rejects.toMatchObject({ code: 'not_found' });
  });
  it('reports scoped operational facts and suppresses the small diversity cohort', async () => {
    const clock = manualClock(TEST_NOW);
    const world = await recruitingWorld({ clock });
    const opening = await opened(world);
    const confidential = await opened(world, { confidential: true, by: world.t });
    await candidate(world, confidential.id, undefined, world.t);
    const added = await candidate(world, opening.id);
    await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('interview'), reason: 'Entrevista antecipada' }, { expectedVersion: added.version });
    const permission = 'huvela.recruiting.insights_view';
    const admin = await accessAdministrator(world.t);
    const profile = await createProfile(admin.ctx, { name: 'Aggregate recruiter', capabilities: [permission], dataClasses: ['recruitment'], aggregateEntitlements: [permission] });
    await grantAccess(admin.ctx, { userId: world.recruiter.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test aggregate scope', reason: 'Test' });
    const ctx = world.recruiter.ctx;
    expect(await openingFunnel(ctx, {})).toEqual(expect.arrayContaining([{ kind: 'screening', entered: 0, reached: 1 }, { kind: 'interview', entered: 1, reached: 1 }]));
    await expect(openingFunnel(ctx, { openingId: confidential.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await workload(ctx, {})).toEqual([expect.objectContaining({ openingId: opening.id, active: 1 })]);
    expect(await sourceReport(ctx, {})).toEqual([expect.objectContaining({ source: 'applied', candidacies: 1 })]);
    expect(await reasonsReport(ctx, {})).toEqual({ reasons: [], notInformed: 0 });
    expect(await timeToFill(ctx, {})).toEqual([expect.objectContaining({ openingId: opening.id, distribution: [], medianDays: null })]);
    expect((await requisitionAgeing(ctx, {})).map(row => row.requisitionId)).toEqual(Array(3).fill(opening.requisitionId));
    clock.advance(Duration.hours(24 * 90));
    const release = await diversityFunnel(ctx, { period: '2026-Q4', dimension: 'self_identification.race' });
    expect(release.outcome).toBe('insufficient');
    expect(release.cells.every(cell => cell.count === null)).toBe(true);
  });

  it('keeps the name off a hiring manager’s record until the configured stage is reached', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world, { identityHiddenUntil: 'interview' });
    const added = await candidate(world, opening.id, 'Nina Teles');
    const detail = () => candidacy(world.manager.ctx, { id: added.id });
    expect((await detail()).person.name).not.toBe('Nina Teles');
    await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('interview'), reason: 'Entrevista antecipada' }, { expectedVersion: added.version });
    expect((await detail()).person.name).toBe('Nina Teles');
  });
  it('creates the Person and the Candidacy under the recruiting source, without any people capability, and audits it', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    await expect(createPerson(world.recruiter.ctx, { civilIdentity: { legalName: 'Sem Permissão' } })).rejects.toBeInstanceOf(HuvelaError);
    const added = await expectAuditEvent(world.t, { action: 'recruiting.candidacy.created', subject: { kind: 'recruiting_candidacy' } }, () => candidate(world, opening.id, 'Juliana Andrade Ribeiro'));
    expect(added).toMatchObject({ number: 1, state: 'active', stageId: opening.stage('application'), version: 1 });
    const actions = (await auditEventsOf(world.t)).map(event => event.action);
    expect(actions).toEqual(expect.arrayContaining(['people.person.created', 'recruiting.candidacy.created']));
    const detail = await candidacy(world.recruiter.ctx, { id: added.id });
    expect(detail).toMatchObject({ viewerRole: 'recruiter', person: { name: 'Juliana Andrade Ribeiro' }, stage: { kind: 'application' }, origin: 'applied' });
    expect(detail.person.contacts?.emails).toEqual([expect.stringContaining('@pessoal.example')]);
    expect(detail.transitions.map(item => item.event)).toEqual(['created']);
    expect(detail.submissions).toHaveLength(1);
  });

  it('shows the duplicate proposals first and adds the same Person only once per Opening', async () => {
    const world = await recruitingWorld();
    const first = await opened(world);
    const second = await opened(world);
    const added = await addCandidacy(world.recruiter.ctx, { openingId: first.id, person: { legalName: 'Paulo Souza Lima', email: 'paulo.lima@pessoal.example' } });
    world.t.people.addPerson({ personId: added.personId, name: 'Paulo Souza Lima' });
    const proposals = await candidateDuplicates(world.recruiter.ctx, { openingId: second.id, legalName: 'Paulo S. Lima', email: 'paulo.lima@pessoal.example' });
    expect(proposals.candidates.map(item => item.personId)).toEqual([added.personId]);
    expect(await failure(addCandidacy(world.recruiter.ctx, { openingId: second.id, person: { legalName: 'Paulo S. Lima', email: 'paulo.lima@pessoal.example' } })))
      .toEqual({ code: 'domain_rule_violated', rule: 'duplicates_to_review' });
    const again = await addCandidacy(world.recruiter.ctx, { openingId: second.id, personId: added.personId });
    expect(again.personId).toBe(added.personId);
    expect(await failure(addCandidacy(world.recruiter.ctx, { openingId: second.id, personId: added.personId }))).toEqual({ code: 'domain_rule_violated', rule: 'already_a_candidate' });
    const kept = await addCandidacy(world.recruiter.ctx, { openingId: second.id, person: { legalName: 'Paulo S. Lima', email: 'paulo.lima@pessoal.example' }, duplicatesReviewed: true });
    expect(kept.personId).not.toBe(added.personId);
    world.t.people.addPerson({ personId: kept.personId, name: 'Paulo S. Lima' });
    expect((await personHistory(world.recruiter.ctx, { personId: added.personId })).map(item => item.opening.id).sort()).toEqual([first.id, second.id].sort());
  });

  it('names nobody outside the recruiter\'s reach and refuses an Opening outside their Grants', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const elsewhere = await world.t.asUser({ id: 'elsewhere' }, { permissions: 'all' });
    const { grantFor } = await import('../../support');
    await grantFor(world.t, elsewhere, { capabilities: ['huvela.recruiting.view', 'huvela.recruiting.manage'], legalEntityIds: [world.other] });
    await addCandidacy(world.recruiter.ctx, { openingId: opening.id, person: { legalName: 'Rita Campos', email: 'rita.campos@pessoal.example' } });
    expect(await failure(candidateDuplicates(elsewhere.ctx, { openingId: opening.id, legalName: 'Rita Campos' }))).toMatchObject({ code: 'no_access' });
    expect(await failure(addCandidacy(world.recruiter.ctx, { openingId: opening.id }))).toEqual({ code: 'invalid_input', rule: 'person_required' });
  });
});

describe('moving, closing and reopening', () => {
  it('moves forward, warns on a skip and a backward move, and keeps every transition', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    const moved = await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('screening') }, { expectedVersion: 1 });
    expect(moved).toMatchObject({ warning: null, version: 2 });
    expect((await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('decision') }, { expectedVersion: 2 })).warning).toBe('skip');
    expect((await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('application') }, { expectedVersion: 3 })).warning).toBe('backward');
    expect(await failure(moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('screening') }, { expectedVersion: 1 }))).toMatchObject({ code: 'version_conflict' });
    expect(await failure(moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('application') }, { expectedVersion: 4 }))).toEqual({ code: 'domain_rule_violated', rule: 'same_stage' });
    expect(await failure(moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('offer') }, { expectedVersion: 4 }))).toEqual({ code: 'domain_rule_violated', rule: 'offer_needs_decision' });
    const detail = await candidacy(world.recruiter.ctx, { id: added.id });
    expect(detail.transitions.map(item => [item.event, item.to?.kind, item.warning])).toEqual([
      ['created', 'application', null],
      ['moved', 'screening', null],
      ['moved', 'decision', 'skip'],
      ['moved', 'application', 'backward'],
    ]);
    const shown = await board(world.recruiter.ctx, { openingId: opening.id });
    expect(shown.stages.find(stage => stage.kind === 'application')!.count).toBe(1);
    expect(shown.cards.map(card => card.id)).toEqual([added.id]);
  });

  it('closes with a reason of its class, never as hired, asks for a note where the reason needs one, and reopens with a reason', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    expect(await failure(closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: await reasonId(world, opening.id, 'hired') }, { expectedVersion: 1 })))
      .toEqual({ code: 'domain_rule_violated', rule: 'hired_needs_offer' });
    const rejected = await reasonId(world, opening.id, 'requirements_not_met');
    const closed = await expectAuditEvent(world.t, { action: 'recruiting.candidacy.closed' }, () =>
      closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: rejected, note: 'Sem experiência com empilhadeira' }, { expectedVersion: 1 }));
    expect(closed).toMatchObject({ state: 'closed', outcome: 'rejected', version: 2 });
    expect(await failure(moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: opening.stage('screening') }, { expectedVersion: 2 }))).toEqual({ code: 'domain_rule_violated', rule: 'candidacy_closed' });
    expect(await failure(reopenCandidacy(world.recruiter.ctx, { id: added.id, reason: ' ' }, { expectedVersion: 2 }))).toEqual({ code: 'invalid_input', rule: 'reason_required' });
    const reopened = await reopenCandidacy(world.recruiter.ctx, { id: added.id, reason: 'Reconsiderada pela gestora' }, { expectedVersion: 2 });
    expect(reopened).toMatchObject({ state: 'active', outcome: null });
    const withdrew = await recordWithdrawal(world.recruiter.ctx, { id: added.id, means: 'phone', note: 'Aceitou outra proposta e avisou por telefone' }, { expectedVersion: 3 });
    expect(withdrew).toMatchObject({ outcome: 'withdrawn' });
    const detail = await candidacy(world.recruiter.ctx, { id: added.id });
    expect(detail).toMatchObject({ closedBy: 'candidate', closeReason: { code: 'withdrew', reasonClass: 'candidate' } });
    expect(detail.transitions.map(item => item.event)).toEqual(['created', 'closed', 'reopened', 'closed']);
    expect(detail.transitions.at(-1)).toMatchObject({ means: 'phone' });
    expect(await failure(recordWithdrawal(world.recruiter.ctx, { id: added.id, means: 'phone', reasonId: await reasonId(world, opening.id, 'withdrew') }, { expectedVersion: 4 })))
      .toEqual({ code: 'domain_rule_violated', rule: 'candidacy_closed' });
    const noted = await candidate(world, opening.id);
    expect(await failure(recordWithdrawal(world.recruiter.ctx, { id: noted.id, means: 'phone', reasonId: await reasonId(world, opening.id, 'withdrew') }, { expectedVersion: 1 })))
      .toEqual({ code: 'invalid_input', rule: 'note_required' });
  });

  it('records a past hire against an existing relationship of the same Person and Legal Entity, consuming a Slot', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world, { slots: 1 });
    const added = await candidate(world, opening.id, 'Davi Moreira');
    const elsewhere = world.t.people.addRelationship({ name: 'Outra Pessoa', legalEntityId: world.le, start: START });
    expect(await failure(recordPastHire(world.recruiter.ctx, { id: added.id, relationshipId: elsewhere.relationshipId, reason: 'Contratação do sistema anterior' }, { expectedVersion: 1 })))
      .toEqual({ code: 'invalid_input', rule: 'relationship_of_another_person' });
    const hired = world.t.people.addRelationship({ personId: added.personId, legalEntityId: world.le, start: START });
    const result = await expectAuditEvent(world.t, { action: 'recruiting.candidacy.past_hire_recorded' }, () =>
      recordPastHire(world.recruiter.ctx, { id: added.id, relationshipId: hired.relationshipId, reason: 'Contratação do sistema anterior' }, { expectedVersion: 1 }));
    expect(result).toMatchObject({ state: 'closed', outcome: 'hired' });
    const shown = await board(world.recruiter.ctx, { openingId: opening.id });
    expect(shown.opening.takesMoves).toBe(false);
    expect(await failure(addCandidacy(world.recruiter.ctx, { openingId: opening.id, person: { legalName: 'Tarde Demais' } }))).toEqual({ code: 'domain_rule_violated', rule: 'opening_filled' });
    expect(await failure(reopenCandidacy(world.recruiter.ctx, { id: added.id, reason: 'Erro' }, { expectedVersion: 2 }))).toEqual({ code: 'domain_rule_violated', rule: 'hired_cannot_reopen' });
  });
});

describe('who sees which Candidacy, and what of it', () => {
  it('lets a hiring-team member see only their Openings\' Candidacies, in their role', async () => {
    const world = await recruitingWorld();
    const line = await opened(world);
    const sales = await opened(world, { unitId: world.units.sales, hiringManager: world.bia.personId });
    const mine = await candidate(world, line.id, 'Lívia Rocha');
    const theirs = await candidate(world, sales.id, 'Caio Prado');
    await closeCandidacy(world.recruiter.ctx, { id: mine.id, reasonId: await reasonId(world, line.id, 'other_candidate_chosen'), note: 'Perfil mais júnior que o pedido' }, { expectedVersion: 1 });
    const marta = await candidacy(world.manager.ctx, { id: mine.id });
    expect(marta).toMatchObject({ viewerRole: 'hiring_manager', person: { name: 'Lívia Rocha', contacts: null }, closeNote: null, closeReason: { code: 'other_candidate_chosen' }, messages: null, history: null });
    expect(await failure(candidacy(world.manager.ctx, { id: theirs.id }))).toEqual({ code: 'not_found', rule: undefined });
    expect(await failure(board(world.manager.ctx, { openingId: sales.id }))).toMatchObject({ code: 'not_found' });
    const joao = await candidacy(world.operator.ctx, { id: mine.id });
    expect(joao).toMatchObject({ viewerRole: 'interviewer', closeReason: null, person: { contacts: null } });
    expect((await candidacyList(world.manager.ctx, { openingId: line.id, state: 'all' })).map(item => item.id)).toEqual([mine.id]);
    expect(await failure(messagesOf(world.manager.ctx, { candidacyId: mine.id }))).toEqual({ code: 'no_access', rule: 'messages_recruiters_only' });
    expect(await failure(moveCandidacy(world.manager.ctx, { id: mine.id, stageId: line.stage('screening') }, { expectedVersion: 2 }))).toMatchObject({ code: 'no_permission' });
  });

  it('puts the hiring manager\'s screening Candidacies on their review list', async () => {
    const world = await recruitingWorld();
    const line = await opened(world);
    const added = await candidate(world, line.id, 'Nina Teles');
    expect(await toReview(world.manager.ctx, {})).toEqual([]);
    await moveCandidacy(world.recruiter.ctx, { id: added.id, stageId: line.stage('screening') }, { expectedVersion: 1 });
    expect((await toReview(world.manager.ctx, {})).map(item => [item.id, item.name, item.opening.id])).toEqual([[added.id, 'Nina Teles', line.id]]);
  });

  it('keeps a confidential Opening\'s candidates from everyone but its team and a Grant for confidential Openings', async () => {
    const world = await recruitingWorld();
    const secret = await opened(world, { confidential: true, by: world.t });
    const added = await candidate(world, secret.id, 'Helena Faria', world.t);
    expect(await failure(candidacy(world.lead.ctx, { id: added.id }))).toMatchObject({ code: 'not_found' });
    expect(await failure(board(world.salesManager.ctx, { openingId: secret.id }))).toMatchObject({ code: 'not_found' });
    expect((await candidacy(world.recruiter.ctx, { id: added.id })).viewerRole).toBe('recruiter');
    expect((await candidacy(world.t.ctx, { id: added.id })).viewerRole).toBe('recruiter');
    expect(await failure(moveCandidacy(world.lead.ctx, { id: added.id, stageId: secret.stage('screening') }, { expectedVersion: 1 }))).toMatchObject({ code: 'not_found' });
    expect(await personHistory(world.lead.ctx, { personId: added.personId })).toEqual([]);
  });
});

describe('notes', () => {
  it('keeps recruiters-only notes from the rest of the team and retracts one\'s own note', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    const team = await addNote(world.manager.ctx, { candidacyId: added.id, body: 'Boa comunicação na triagem', visibility: 'team' });
    expect(await failure(addNote(world.manager.ctx, { candidacyId: added.id, body: 'Só para recrutadores', visibility: 'recruiters' }))).toEqual({ code: 'no_access', rule: 'recruiters_only_note' });
    await expectAuditEvent(world.t, { action: 'recruiting.candidacy_note.added' }, () =>
      addNote(world.recruiter.ctx, { candidacyId: added.id, body: 'Pretensão acima da faixa', visibility: 'recruiters' }));
    expect((await candidacy(world.manager.ctx, { id: added.id })).notes.map(note => note.body)).toEqual(['Boa comunicação na triagem']);
    expect((await candidacy(world.recruiter.ctx, { id: added.id })).notes.map(note => note.body)).toEqual(['Boa comunicação na triagem', 'Pretensão acima da faixa']);
    expect((await candidacy(world.operator.ctx, { id: added.id })).notes).toEqual([]);
    expect(await failure(retractNote(world.recruiter.ctx, { id: team.id, reason: 'Não é minha' }))).toEqual({ code: 'no_access', rule: 'not_your_note' });
    await retractNote(world.manager.ctx, { id: team.id, reason: 'Escrita na candidatura errada' });
    expect((await candidacy(world.recruiter.ctx, { id: added.id })).notes[0]).toMatchObject({ retracted: true, body: null });
    expect(await failure(retractNote(world.manager.ctx, { id: team.id, reason: 'De novo' }))).toEqual({ code: 'domain_rule_violated', rule: 'note_already_retracted' });
  });
});

describe('Messages and "not informed"', () => {
  it('prepares a Message from a template, records it as sent, and informs the rejected candidate', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id, 'Bruna Lopes');
    expect(await failure(saveMessageTemplate(world.t.ctx, { kind: 'rejection', name: 'Retorno', locale: 'pt-br', subject: 'Olá', body: 'Motivo: {{reason}}' })))
      .toEqual({ code: 'invalid_input', rule: 'unknown_merge_field' });
    const template = await saveMessageTemplate(world.t.ctx, {
      kind: 'rejection',
      name: 'Retorno após triagem',
      locale: 'pt-br',
      subject: 'Sua candidatura para {{opening_title}}',
      body: 'Olá, {{person_name}}. Agradecemos seu interesse na {{legal_entity}}.',
    });
    await closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: await reasonId(world, opening.id, 'requirements_not_met') }, { expectedVersion: 1 });
    expect((await notInformed(world.recruiter.ctx, { openingId: opening.id })).lines.map(line => [line.candidacyId, line.name])).toEqual([[added.id, 'Bruna Lopes']]);
    expect((await board(world.recruiter.ctx, { openingId: opening.id })).closed).toEqual({ count: 1, notInformed: 1 });
    const prepared = await prepareMessage(world.recruiter.ctx, { candidacyId: added.id, templateId: template.id, channel: 'email_external' });
    expect(prepared).toMatchObject({ kind: 'rejection', state: 'draft', subject: 'Sua candidatura para Operadores de produção', body: expect.stringContaining('Olá, Bruna Lopes.') });
    expect(prepared.recipient.emails).toHaveLength(1);
    expect((await notInformed(world.recruiter.ctx, { openingId: opening.id })).count).toBe(1);
    const sent = await expectAuditEvent(world.t, { action: 'recruiting.message.recorded_sent' }, () =>
      recordMessageSent(world.recruiter.ctx, { id: prepared.id }, { expectedVersion: 1 }));
    expect(sent).toMatchObject({ state: 'recorded_sent', recordedByStaff: true });
    expect(await failure(recordMessageSent(world.recruiter.ctx, { id: prepared.id }, { expectedVersion: 2 }))).toEqual({ code: 'domain_rule_violated', rule: 'message_already_recorded' });
    expect((await notInformed(world.recruiter.ctx, { openingId: opening.id })).count).toBe(0);
    expect((await messagesOf(world.recruiter.ctx, { candidacyId: added.id })).map(item => item.state)).toEqual(['recorded_sent']);
  });

  it('marks a closed Candidacy that cannot be informed, with a reason', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    expect(await failure(markCannotBeInformed(world.recruiter.ctx, { candidacyId: added.id, reason: 'Sem contato' }, { expectedVersion: 1 }))).toEqual({ code: 'domain_rule_violated', rule: 'candidacy_not_closed' });
    await closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: await reasonId(world, opening.id, 'requirements_not_met') }, { expectedVersion: 1 });
    await expectAuditEvent(world.t, { action: 'recruiting.candidacy.cannot_be_informed' }, () =>
      markCannotBeInformed(world.recruiter.ctx, { candidacyId: added.id, reason: 'E-mail e telefone inválidos' }, { expectedVersion: 2 }));
    expect((await notInformed(world.recruiter.ctx, {})).count).toBe(0);
    expect((await candidacy(world.manager.ctx, { id: added.id })).cannotInformReason).toBeNull();
  });
});

describe('the Talent Profile', () => {
  it('saves the professional content and tags for recruiters and shows the rest of the team the content only', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const added = await candidate(world, opening.id);
    expect(await failure(saveProfile(world.recruiter.ctx, { personId: added.personId, experience: [{ title: 'Operador', organization: null, from: '2024-13', to: null, description: null }] }, { expectedVersion: 0 })))
      .toEqual({ code: 'invalid_input', rule: 'month_invalid' });
    const saved = await expectAuditEvent(world.t, { action: 'recruiting.talent_profile.created' }, () => saveProfile(world.recruiter.ctx, {
      personId: added.personId,
      headline: 'Operadora de empilhadeira',
      experience: [{ title: 'Operadora de empilhadeira', organization: 'Armazém Exemplo', from: '2021-03', to: null, description: null }],
      languages: [{ language: 'Espanhol', level: 'intermediate' }],
      preferences: { availability: 'Imediata', relocation: false },
    }, { expectedVersion: 0 }));
    expect(saved).toMatchObject({ headline: 'Operadora de empilhadeira', version: 1, tags: [] });
    expect(await failure(setTags(world.recruiter.ctx, { personId: added.personId, tags: ['nao_existe'] }, { expectedVersion: 1 }))).toEqual({ code: 'invalid_input', rule: 'unknown_tag' });
    expect((await setTags(world.recruiter.ctx, { personId: added.personId, tags: ['forklift'] }, { expectedVersion: 1 })).tags).toEqual(['forklift']);
    const shown = await talentProfile(world.manager.ctx, { personId: added.personId });
    expect(shown).toMatchObject({ headline: 'Operadora de empilhadeira', tags: null, preferences: null, canEdit: false });
    expect(await failure(saveProfile(world.manager.ctx, { personId: added.personId, headline: 'X' }, { expectedVersion: 2 }))).toMatchObject({ code: 'no_permission' });
  });
});

describe('the selection record (ADR 0072)', () => {
  it('restricts one Candidacy\'s record after its operational window without touching another of the same Person', async () => {
    const clock = manualClock(TEST_NOW);
    const world = await recruitingWorld({ clock });
    const first = await opened(world);
    const second = await opened(world);
    const added = await candidate(world, first.id, 'Otávio Reis');
    const other = await addCandidacy(world.recruiter.ctx, { openingId: second.id, personId: added.personId });
    await closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: await reasonId(world, first.id, 'requirements_not_met') }, { expectedVersion: 1 });
    clock.advance(Duration.hours(24 * 91));
    await runDue(world.t.ctx);
    const record = (id: Id) => ({ activity: 'recruiting.selection', legalEntityId: world.le, personId: added.personId, instance: { kind: 'recruiting_candidacy', id } });
    expect((await retentionStateOf(world.t.ctx, record(added.id))).state).toBe('retained_restricted');
    expect((await retentionStateOf(world.t.ctx, record(other.id))).state).toBe('active');
    expect(await failure(candidacy(world.recruiter.ctx, { id: added.id }))).toMatchObject({ code: 'not_found' });
    expect((await candidacy(world.recruiter.ctx, { id: other.id })).state).toBe('active');
    expect((await personHistory(world.recruiter.ctx, { personId: added.personId })).map(item => item.candidacyId)).toEqual([other.id]);
  });

  it('exports every Candidacy of the Person and erases one instance or a Legal Entity\'s Candidacies', async () => {
    const world = await recruitingWorld();
    const first = await opened(world);
    const second = await opened(world);
    const added = await candidate(world, first.id, 'Sara Nunes');
    const other = await addCandidacy(world.recruiter.ctx, { openingId: second.id, personId: added.personId });
    await addNote(world.recruiter.ctx, { candidacyId: added.id, body: 'Nota para o export', visibility: 'team' });
    await closeCandidacy(world.recruiter.ctx, { id: added.id, reasonId: await reasonId(world, first.id, 'requirements_not_met') }, { expectedVersion: 1 });
    const declaration = recruitingPrivacy.find(item => item.activity === 'recruiting.selection')!;
    const exported = await defineQuery('test.recruitingExport135', async ctx => declaration.export(ctx, added.personId))(world.t.ctx, {}) as { title: string; notes: { body: string }[]; transitions: unknown[] }[];
    expect(exported).toHaveLength(2);
    expect(exported[0]).toMatchObject({ title: 'Operadores de produção', notes: [{ body: 'Nota para o export' }] });
    const erase = defineCommand('test.recruitingErase135', async (ctx: CommandContext, input: { instance?: Id }) => {
      await underDisposal(ctx, () => declaration.erase(ctx, added.personId, { legalEntityId: world.le, ...(input.instance ? { instance: { kind: 'recruiting_candidacy', id: input.instance } } : {}) } as Parameters<typeof declaration.erase>[2]));
      await recordTestAuditEvent(ctx, 'test.recruiting.erased');
    });
    await erase(world.t.ctx, { instance: added.id });
    const left = async () => (await world.t.db.select({ id: recruitingCandidacy.id }).from(recruitingCandidacy)
      .where(and(eq(recruitingCandidacy.organizationId, world.t.organization.id), eq(recruitingCandidacy.personId, added.personId)))).map(row => row.id);
    expect(await left()).toEqual([other.id]);
    await erase(world.t.ctx, {});
    expect(await left()).toEqual([]);
  });
});

describe('For me', () => {
  it('shows a candidate their own Candidacies with a simplified status', async () => {
    const world = await recruitingWorld();
    const opening = await opened(world);
    const own = await addCandidacy(world.recruiter.ctx, { openingId: opening.id, personId: world.bia.personId, origin: 'internal' });
    const bia = await myCandidacies(world.salesManager.ctx, {});
    expect(bia.map(item => [item.id, item.status])).toEqual([[own.id, 'in_process']]);
    expect(await myCandidacies(world.manager.ctx, {})).toEqual([]);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/candidacies/[id]',
  route: candidacyRoute,
  arrange: async t => ({ params: { id: (await arrangedCandidacy(t)).id } }),
  population: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, subject.personId);
      return { request: { params: { id: created.id } }, markers: [created.id] };
    },
  },
  involvement: {
    arrange: async (t, subject) => {
      const created = await arrangedCandidacy(t, subject.legalEntityId, undefined, subject.member);
      return { request: { params: { id: created.id } }, markers: [created.id] };
    },
  },
});

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/candidacies/[id]/selection-record',
  route: selectionRoute,
  arrange: async t => ({ params: { id: (await arrangedCandidacy(t)).id } }),
  population: {
    capability: 'huvela.recruiting.view',
    arrange: async (t, subject) => {
      const candidate = await arrangedCandidacy(t, subject.legalEntityId, subject.personId);
      const marker = 'Corrigiu a data de conclusão';
      await recordCorrection(t.ctx, { id: candidate.id, means: 'phone', description: marker });
      return { request: { params: { id: candidate.id } }, markers: [marker] };
    },
  },
});

let arranged = 0;

/** A Candidacy on an Opening arranged by the matrix's broad user, optionally with a team member over a dated interval. */
async function arrangedCandidacy(t: TestContext, legalEntityId?: Id, personId?: Id, member?: { personId: Id; from: LocalDate; until: LocalDate | null }) {
  arranged += 1;
  await ensureDefaults(t.ctx);
  const entity = legalEntityId ?? (await testLegalEntities(t, 1))[0]!;
  const root = (await orgChoices(t.ctx, {})).units.find(item => item.parentId === null)
    ?? await saveUnit(t.ctx, { name: 'Raiz do teste', parentId: null, typeCode: 'company', validFrom: START });
  const unit = await saveUnit(t.ctx, { name: `Unidade do teste ${arranged}`, parentId: root.id, typeCode: 'department', validFrom: START });
  const job = await saveJob(t.ctx, { code: `JOB-CAND-${arranged}`, title: 'Cargo do teste', validFrom: START });
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' }).catch(() => null);
  const hiring = t.people.addRelationship({ name: `Gestor do teste ${arranged}`, legalEntityId: entity, start: START });
  const draft = await draftRequisition(t.ctx, { title: 'Vaga do teste', legalEntityId: entity, unitId: unit.id, jobId: job.id, kind: 'new', slots: 1, hiringManagerPersonId: hiring.personId });
  await authoriseRequisitionDirectly(t.ctx, { id: draft.id });
  const template = await savePipelineTemplate(t.ctx, { name: `Modelo do teste ${arranged}`, stages: STAGES });
  const recruiter = t.people.addRelationship({ name: `Recrutadora do teste ${arranged}`, legalEntityId: entity, start: START });
  const opening = await openOpening(t.ctx, { requisitionId: draft.id, templateId: template.id, members: [{ personId: recruiter.personId, role: 'recruiter', lead: true }] });
  if (member) {
    const { recruitingOpeningMember } = await import('../../../server/areas/recruiting/schema');
    await t.db.insert(recruitingOpeningMember).values({
      organizationId: t.organization.id,
      openingId: opening.id,
      personId: member.personId,
      role: 'interviewer',
      lead: false,
      validFrom: member.from,
      validTo: member.until,
      addedBy: 'test',
    });
  }
  const subject = personId ?? t.people.addRelationship({ name: `Candidato do teste ${arranged}`, legalEntityId: entity, start: START }).personId;
  return addCandidacy(t.ctx, { openingId: opening.id, personId: subject });
}
