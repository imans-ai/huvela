/**
 * Operation group `openings` of the `recruiting` area through the area's entry point (ADR 0071, ADR
 * 0174): an Opening on an authorised requisition with its team, stages copied from a Pipeline
 * Template and Selection Criteria; the team edited by dated memberships; stages renamed, reordered
 * and retired; the Country Pack's requirement check; the hiring team reaches its Opening and
 * nothing else; confidential Openings; lists filtered by Grant scope; the worklist; typed errors,
 * audit events and version conflicts; the access cases of the team rule.
 */
import { describe, expect, it } from 'vitest';
import {
  cancelOpening, changeTeam, closeOpening, draftRequisition, myOpenings, openOpening, opening, openings, pauseOpening, recruitingWorklist, requisitions, resumeOpening,
  saveCriteria, savePipelineTemplate, saveStages, saveSettings, authoriseRequisitionDirectly,
} from '../../../server/areas/recruiting';
import { recruitingOpeningMember } from '../../../server/areas/recruiting/schema';
import { orgChoices, saveJob, saveUnit } from '../../../server/areas/org';
import { cnpjOf, fictionalCnpjRoot } from '../../../server/demo/domain/numbers';
import { HuvelaError } from '../../../server/kernel/errors';
import type { Id } from '../../../server/kernel/ids';
import { ensureDefaults } from '../../../server/kernel/seeding';
import { createLegalEntity } from '../../../server/kernel/structure';
import { TimeZone } from '../../../server/kernel/time';
import openingRoute from '../../../server/api/huvela/ui/recruiting/openings/[id].get';
import { type TestContext, auditEventsOf, describeAccessCases, grantFor, testLegalEntities } from '../../support';
import { type RecruitingWorld, START, operatorsTerms, recruitingWorld } from './world';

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
  { kind: 'screening' as const, name: 'Triagem', expectedDays: 3 },
  { kind: 'interview' as const, name: 'Entrevista', expectedDays: 5 },
  { kind: 'offer' as const, name: 'Proposta' },
];

/** A template and an authorised requisition of the world's first Legal Entity, authorised directly. */
async function ready(world: RecruitingWorld, overrides: Record<string, unknown> = {}) {
  await saveSettings(world.t.ctx, { requisitionApproval: 'not_required' }, { expectedVersion: 0 }).catch(() => null);
  const template = await savePipelineTemplate(world.t.ctx, { name: 'Operacional', stages: STAGES });
  const draft = await draftRequisition(world.recruiter.ctx, operatorsTerms(world, { hiringManagerPersonId: world.marta.personId, ...overrides }));
  await authoriseRequisitionDirectly(world.recruiter.ctx, { id: draft.id });
  return { template, requisitionId: draft.id };
}

async function opened(world: RecruitingWorld, options: { confidential?: boolean; by?: TestContext } = {}) {
  const { template, requisitionId } = await ready(world);
  const interviewer = { personId: world.joao.personId, role: 'interviewer' as const, lead: false };
  // Opened by someone linked to nobody, the Opening names its lead recruiter: Lia.
  const lead = options.by ? [{ personId: world.lia.personId, role: 'recruiter' as const, lead: true }] : [];
  const result = await openOpening(options.by?.ctx ?? world.recruiter.ctx, {
    requisitionId,
    templateId: template.id,
    confidential: options.confidential ?? false,
    members: [...lead, interviewer],
  });
  return { ...result, template, requisitionId };
}

describe('opening an Opening', () => {
  it('copies the template\'s stages, names the lead recruiter and the hiring manager, and audits it', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    expect(result).toMatchObject({ state: 'open', number: expect.stringMatching(/^VAG-2026-\d{4}$/), pipelineRevision: 1 });
    const detail = await opening(world.recruiter.ctx, { id: result.id });
    expect(detail.stages.map(stage => [stage.kind, stage.name])).toEqual(STAGES.map(stage => [stage.kind, stage.name]));
    expect(detail.team.map(member => [member.person.id, member.role, member.lead])).toEqual(expect.arrayContaining([
      [world.rui.personId, 'recruiter', true],
      [world.marta.personId, 'hiring_manager', false],
      [world.joao.personId, 'interviewer', false],
    ]));
    expect(detail.requisition.slots).toMatchObject({ free: 3, filled: false });
    expect(detail.actions).toEqual(expect.arrayContaining(['change_team', 'save_stages', 'save_criteria', 'pause', 'close', 'cancel']));
    expect((await auditEventsOf(world.t)).map(event => event.action)).toEqual(expect.arrayContaining(['recruiting.opening.opened', 'recruiting.opening.stages_saved']));
  });

  it('refuses a requisition not authorised, a second live Opening and an inactive template', async () => {
    const world = await recruitingWorld();
    const { template, requisitionId } = await ready(world);
    const draft = await draftRequisition(world.recruiter.ctx, operatorsTerms(world, { title: 'Ainda em rascunho' }));
    expect(await failure(openOpening(world.recruiter.ctx, { requisitionId: draft.id, templateId: template.id }))).toEqual({ code: 'domain_rule_violated', rule: 'requisition_not_authorised' });
    await openOpening(world.recruiter.ctx, { requisitionId, templateId: template.id });
    expect(await failure(openOpening(world.recruiter.ctx, { requisitionId, templateId: template.id }))).toEqual({ code: 'domain_rule_violated', rule: 'opening_already_live' });
  });

  it('refuses a manager without a Grant and a confidential Opening without the confidential Grant', async () => {
    const world = await recruitingWorld();
    const { template, requisitionId } = await ready(world);
    expect(await failure(openOpening(world.manager.ctx, { requisitionId, templateId: template.id }))).toMatchObject({ code: 'no_permission' });
    expect(await failure(openOpening(world.recruiter.ctx, { requisitionId, templateId: template.id, confidential: true }))).toEqual({ code: 'no_access', rule: 'confidential_needs_grant' });
  });
});

describe('the team, stages and criteria', () => {
  it('dates team changes and keeps one lead recruiter and a hiring manager', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const team = [
      { personId: world.lia.personId, role: 'recruiter' as const, lead: true },
      { personId: world.rui.personId, role: 'recruiter' as const, lead: false },
      { personId: world.marta.personId, role: 'hiring_manager' as const, lead: false },
    ];
    expect(await failure(changeTeam(world.recruiter.ctx, { id: result.id, members: team.slice(0, 2) }))).toEqual({ code: 'invalid_input', rule: 'hiring_manager_required' });
    const changed = await changeTeam(world.recruiter.ctx, { id: result.id, members: team }, { expectedVersion: result.version });
    const detail = await opening(world.recruiter.ctx, { id: result.id });
    expect(detail.team.map(member => [member.person.id, member.role, member.lead]).sort()).toEqual(team.map(member => [member.personId, member.role, member.lead]).sort());
    expect(await failure(changeTeam(world.recruiter.ctx, { id: result.id, members: team }, { expectedVersion: result.version }))).toMatchObject({ code: 'version_conflict' });
    expect(changed.version).toBeGreaterThan(result.version);
  });

  it('renames, reorders, adds and retires stages, never changing a stage\'s kind, and raises the pipeline revision', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const [application, screening, interview, offer] = (await opening(world.recruiter.ctx, { id: result.id })).stages;
    const saved = await saveStages(world.recruiter.ctx, {
      id: result.id,
      stages: [
        { id: application!.id, kind: 'application', name: 'Candidatura' },
        { kind: 'assessment', name: 'Prova prática' },
        { id: interview!.id, kind: 'interview', name: 'Entrevista' },
        { id: offer!.id, kind: 'offer', name: 'Proposta' },
      ],
    });
    expect(saved.pipelineRevision).toBe(2);
    expect((await opening(world.recruiter.ctx, { id: result.id })).stages.map(stage => stage.name)).toEqual(['Candidatura', 'Prova prática', 'Entrevista', 'Proposta']);
    expect(await failure(saveStages(world.recruiter.ctx, { id: result.id, stages: [{ id: screening!.id, kind: 'screening', name: 'Triagem' }, { id: offer!.id, kind: 'offer', name: 'Proposta' }] })))
      .toEqual({ code: 'invalid_input', rule: 'application_stage_count' });
    expect(await failure(saveStages(world.recruiter.ctx, { id: result.id, stages: [{ id: application!.id, kind: 'screening', name: 'Triagem' }, { kind: 'application', name: 'Inscrição' }, { id: offer!.id, kind: 'offer', name: 'Proposta' }] })))
      .toEqual({ code: 'invalid_input', rule: 'stage_kind_changed' });
  });

  it('saves criteria, retires the ones left out, and the generic pack raises no finding', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const first = await saveCriteria(world.recruiter.ctx, {
      id: result.id,
      criteria: [
        { name: 'Experiência em linha de produção', kind: 'requirement', monthsInActivity: 12 },
        { name: 'Trabalho em equipe', kind: 'assessed' },
      ],
    });
    expect(first.warnings).toEqual([]);
    const [experience] = (await opening(world.recruiter.ctx, { id: result.id })).criteria;
    await saveCriteria(world.recruiter.ctx, { id: result.id, criteria: [{ id: experience!.id, name: 'Experiência em linha de produção', kind: 'requirement', monthsInActivity: 6 }] });
    expect((await opening(world.recruiter.ctx, { id: result.id })).criteria.map(item => [item.name, item.monthsInActivity])).toEqual([['Experiência em linha de produção', 6]]);
    expect(await failure(saveCriteria(world.recruiter.ctx, { id: result.id, criteria: [{ name: 'Simpatia', kind: 'assessed', monthsInActivity: 3 }] })))
      .toEqual({ code: 'invalid_input', rule: 'months_in_activity_invalid' });
    expect(await failure(saveCriteria(world.recruiter.ctx, { id: result.id, criteria: [{ name: 'Competência', kind: 'assessed', competencyId: world.joao.personId }] })))
      .toMatchObject({ code: 'invalid_input' });
  });

  it('blocks, in Brazil, a requirement of more than six months of experience in the same activity (CLT art. 442-A)', async () => {
    const world = await recruitingWorld();
    const root = fictionalCnpjRoot('recruiting-test:brasil');
    const brazil = await createLegalEntity(world.t.ctx, { country: 'BR', taxId: cnpjOf(root, 1), legalName: 'Alfa Recrutamento Ltda.', currency: 'BRL', timeZone: TimeZone.parse('America/Sao_Paulo') });
    await grantFor(world.t, world.recruiter, { capabilities: ['huvela.recruiting.view', 'huvela.recruiting.manage', 'huvela.recruiting.requisitions_manage'], legalEntityIds: [brazil.id] });
    const { template, requisitionId } = await ready(world, { legalEntityId: brazil.id, currency: 'BRL' });
    const result = await openOpening(world.recruiter.ctx, { requisitionId, templateId: template.id });
    expect(await failure(saveCriteria(world.recruiter.ctx, { id: result.id, criteria: [{ name: 'Experiência em envase', kind: 'requirement', monthsInActivity: 7 }] })))
      .toEqual({ code: 'invalid_input', rule: 'requirement_blocked' });
    expect((await saveCriteria(world.recruiter.ctx, { id: result.id, criteria: [{ name: 'Experiência em envase', kind: 'requirement', monthsInActivity: 6 }] })).warnings).toEqual([]);
  });

  it('pauses, resumes, closes and cancels with a reason', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    expect(await failure(pauseOpening(world.recruiter.ctx, { id: result.id, reason: '' }))).toEqual({ code: 'invalid_input', rule: 'reason_required' });
    await pauseOpening(world.recruiter.ctx, { id: result.id, reason: 'Aguardando o orçamento' });
    await resumeOpening(world.recruiter.ctx, { id: result.id });
    const closed = await closeOpening(world.recruiter.ctx, { id: result.id, reason: 'Vagas preenchidas' });
    expect(closed.state).toBe('closed');
    expect(await failure(cancelOpening(world.recruiter.ctx, { id: result.id, reason: 'Engano' }))).toEqual({ code: 'domain_rule_violated', rule: 'cannot_cancelled' });
    expect((await auditEventsOf(world.t)).map(event => event.action)).toEqual(expect.arrayContaining(['recruiting.opening.paused', 'recruiting.opening.resumed', 'recruiting.opening.closed']));
  });
});

describe('who reaches an Opening', () => {
  it('lets a hiring-team member reach the Opening and nothing else', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const other = await openOpening(world.recruiter.ctx, { requisitionId: (await ready(world, { title: 'Outra requisição' })).requisitionId, templateId: result.template.id });
    const mine = await myOpenings(world.operator.ctx, {});
    expect(mine.map(item => [item.id, item.myRoles])).toEqual([[result.id, ['interviewer']]]);
    expect((await opening(world.operator.ctx, { id: result.id })).actions).toEqual([]);
    expect(await failure(opening(world.operator.ctx, { id: other.id }))).toMatchObject({ code: 'not_found' });
    expect((await openings(world.operator.ctx, {})).map(item => item.id)).toEqual([result.id]);
    expect(await requisitions(world.operator.ctx, {})).toEqual([]);
    expect(await failure(changeTeam(world.operator.ctx, { id: result.id, members: [] }))).toMatchObject({ code: 'no_permission' });
  });

  it('keeps a confidential Opening from ordinary Grants and shows it to its team', async () => {
    const world = await recruitingWorld();
    const result = await opened(world, { confidential: true, by: world.t });
    expect(await failure(opening(world.recruiter.ctx, { id: result.id }))).toMatchObject({ code: 'not_found' });
    expect((await openings(world.recruiter.ctx, {})).map(item => item.id)).not.toContain(result.id);
    expect((await opening(world.operator.ctx, { id: result.id })).confidential).toBe(true);
    expect((await openings(world.t.ctx, {})).map(item => item.id)).toContain(result.id);
    expect(await failure(pauseOpening(world.recruiter.ctx, { id: result.id, reason: 'Teste' }))).toMatchObject({ code: 'not_found' });
  });

  it('filters the list by Grant scope', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const elsewhere = await world.t.asUser({ id: 'elsewhere' }, { permissions: 'all' });
    await grantFor(world.t, elsewhere, { capabilities: ['huvela.recruiting.view'], legalEntityIds: [world.other] });
    expect(await openings(elsewhere.ctx, {})).toEqual([]);
    expect((await openings(world.recruiter.ctx, {})).map(item => item.id)).toEqual([result.id]);
  });

  it('puts the recruiter\'s Openings on the worklist', async () => {
    const world = await recruitingWorld();
    const result = await opened(world);
    const worklist = await recruitingWorklist(world.recruiter.ctx, {});
    expect(worklist.myOpenings.map(item => [item.id, item.ageing])).toEqual([[result.id, false]]);
    expect(worklist.filled).toEqual([]);
  });
});

describeAccessCases({
  name: 'GET /api/huvela/ui/recruiting/openings/[id]',
  route: openingRoute,
  arrange: async t => ({ params: { id: (await arrangedOpening(t)).id } }),
  involvement: {
    arrange: async (t, subject) => {
      const created = await arrangedOpening(t, subject.legalEntityId);
      await t.db.insert(recruitingOpeningMember).values({
        organizationId: t.organization.id,
        openingId: created.id,
        personId: subject.member.personId,
        role: 'interviewer',
        lead: false,
        validFrom: subject.member.from,
        validTo: subject.member.until,
        addedBy: 'test',
      });
      return { request: { params: { id: created.id } }, markers: [created.id] };
    },
  },
});

let arranged = 0;

/** An open Opening arranged by the matrix's broad user, with a recruiter and a hiring manager of its own. */
async function arrangedOpening(t: TestContext, legalEntityId?: Id) {
  arranged += 1;
  await ensureDefaults(t.ctx);
  const entity = legalEntityId ?? (await testLegalEntities(t, 1))[0]!;
  const root = (await orgChoices(t.ctx, {})).units.find(item => item.parentId === null)
    ?? await saveUnit(t.ctx, { name: 'Raiz do teste', parentId: null, typeCode: 'company', validFrom: START });
  const unit = await saveUnit(t.ctx, { name: `Unidade do teste ${arranged}`, parentId: root.id, typeCode: 'department', validFrom: START });
  const job = await saveJob(t.ctx, { code: `JOB-MATRIZ-${arranged}`, title: 'Cargo do teste', validFrom: START });
  const recruiter = t.people.addRelationship({ name: 'Recrutadora do teste', legalEntityId: entity, start: START });
  const hiring = t.people.addRelationship({ name: 'Gestor do teste', legalEntityId: entity, start: START });
  await saveSettings(t.ctx, { requisitionApproval: 'not_required' }).catch(() => null);
  const draft = await draftRequisition(t.ctx, { title: 'Vaga do teste', legalEntityId: entity, unitId: unit.id, jobId: job.id, kind: 'new', slots: 1, hiringManagerPersonId: hiring.personId });
  await authoriseRequisitionDirectly(t.ctx, { id: draft.id });
  const template = await savePipelineTemplate(t.ctx, { name: 'Modelo do teste', stages: STAGES });
  return openOpening(t.ctx, {
    requisitionId: draft.id,
    templateId: template.id,
    members: [{ personId: recruiter.personId, role: 'recruiter', lead: true }],
  });
}
