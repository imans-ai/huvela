/**
 * Development Plans through the `performance` entry point: the Person's own plan active at once, a
 * manager's draft accepted by the Person or activated for a Person without a user account,
 * completion and cancellation, objectives of each kind, actions with owners and due dates, the
 * "manager" owner re-resolved after a change of reporting line, a contributed action kind whose
 * status is derived and whose completion event is reconciled by reference, a proposal from a
 * released review's gaps that writes nothing until confirmed, the plan travelling with the Person,
 * typed refusals and audit events.
 */
import { and, eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  PERFORMANCE_PARTICIPATE, acceptPlan, activatePlan, cancelPlan, completePlan, cycleReviews, draftPlan, form, planFor, proposeFromResult, recordActionProgress, releaseReview,
  review, saveAction, saveObjective, submitConclusion, submitForm, teamPlans,
} from '../../../server/areas/performance';
import { catalogue } from '../../../server/areas/competencies';
import { registerDevelopmentActionKind, registerObjectiveReferenceKind } from '../../../server/areas/performance/ports';
import { performanceDevelopmentObjective, performanceDevelopmentPlan } from '../../../server/areas/performance/schema';
import { movementApplied } from '../../../server/areas/people';
import { reconcilePlacement } from '../../../server/areas/performance/development/plans';
import { defineCommand } from '../../../server/kernel/http';
import { Id } from '../../../server/kernel/ids';
import { defineEventType, drainOutbox, publish } from '../../../server/kernel/outbox';
import type { LocalDate } from '../../../server/kernel/time';
import { auditEventsOf, expectAuditEvent, recordTestAuditEvent, testSubjectKind } from '../../support';
import { type Member, SINCE, type World, answersFor, days, formOf, launchedCycle, publishedTemplate, world } from './world';

const ctxOf = (member: Member) => member.user!.ctx;

const removals: (() => void)[] = [];
afterEach(() => {
  while (removals.length > 0) removals.pop()!();
});

const courseCompleted = defineEventType('performance-test.course.completed.v1', z.object({ personId: Id.schema, itemId: z.string() }));

const announceCompletion = defineCommand('performance-test.announceCourseCompleted', async (ctx, input: { personId: Id; itemId: string }) => {
  await recordTestAuditEvent(ctx);
  await publish(ctx, courseCompleted, { subject: { kind: testSubjectKind, id: input.personId }, data: input });
});

const announceTermination = defineCommand('performance-test.announceTermination', async (ctx, input: { personId: Id; relationshipId: Id; legalEntityId: Id; effectiveDate: LocalDate }) => {
  await recordTestAuditEvent(ctx);
  await publish(ctx, movementApplied, {
    subject: { kind: testSubjectKind, id: input.relationshipId },
    data: { movementId: Id.parse('01900000-0000-7000-8000-000000000195'), ...input, type: 'termination', reasonClass: null, factGroups: [], correctsMovementId: null, batchId: null },
  });
});

const placement = defineCommand('performance-test.reconcilePlacement', async (ctx, input: { personId: Id }) => {
  await recordTestAuditEvent(ctx);
  return reconcilePlacement(ctx, input);
});

/** Ana under a new manager, in the fake people port. */
function moveAna(w: World, managerRelationshipId: Id, end: LocalDate | null = null) {
  w.t.people.addRelationship({ relationshipId: w.ana.relationshipId, personId: w.ana.personId, legalEntityId: w.legalEntityId, start: SINCE, end, managerId: managerRelationshipId });
}

describe('the plan life cycle', () => {
  it('makes the Person\'s own plan active at once, keeps one active plan, and shows it to the manager today only', async () => {
    const w = await world();
    const drafted = await expectAuditEvent(w.t, { action: 'performance.development_plan.drafted', subject: { kind: 'performance_development_plan', personId: w.ana.personId } }, () =>
      draftPlan(ctxOf(w.ana), { title: 'Liderar o turno da manhã', targetOn: days(180) }));
    expect(drafted.state).toBe('active');
    await expect(draftPlan(ctxOf(w.ana), { title: 'Outro' })).rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'development.active_plan_exists' } });
    await expect(draftPlan(ctxOf(w.ana), { title: 'Antigo', targetOn: days(-1) })).rejects.toMatchObject({ code: 'domain_rule_violated' });

    const mine = await planFor(ctxOf(w.ana), { personId: w.ana.personId });
    expect(mine).toMatchObject({ lens: 'person', active: { id: drafted.id, draftedBy: 'person', can: { edit: true, complete: true, cancel: true, accept: false } }, draft: null, canDraft: false });
    const asManager = await planFor(ctxOf(w.manager), { personId: w.ana.personId });
    expect(asManager).toMatchObject({ lens: 'manager', active: { id: drafted.id, role: 'manager' }, canDraft: true });
    await expect(planFor(ctxOf(w.chief), { personId: w.ana.personId })).rejects.toMatchObject({ code: 'not_found' });
    expect(await planFor(ctxOf(w.hr), { personId: w.ana.personId })).toMatchObject({ lens: 'hr', active: { id: drafted.id, can: { edit: false, cancel: false } } });
    expect(await teamPlans(ctxOf(w.manager), {})).toEqual(expect.arrayContaining([
      expect.objectContaining({ person: expect.objectContaining({ personId: w.ana.personId }), plan: expect.objectContaining({ id: drafted.id, state: 'active' }) }),
      expect.objectContaining({ person: expect.objectContaining({ personId: w.bruno.personId, hasAccount: false }), plan: null }),
    ]));
  });

  it('keeps a manager\'s draft for the manager to edit until the Person accepts it', async () => {
    const w = await world();
    await expect(draftPlan(ctxOf(w.chief), { personId: w.ana.personId, title: 'Do chefe' })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'development.not_manager' } });
    const drafted = await draftPlan(ctxOf(w.manager), { personId: w.ana.personId, title: 'Preparar para supervisão' });
    expect(drafted.state).toBe('draft');
    await expect(draftPlan(ctxOf(w.manager), { personId: w.ana.personId, title: 'Outro rascunho' })).rejects.toMatchObject({ details: { rule: 'development.draft_exists' } });
    await expect(saveObjective(ctxOf(w.ana), { planId: drafted.id, kind: 'text', text: 'Minha ideia' })).rejects.toMatchObject({ details: { rule: 'development.draft_of_manager' } });
    await saveObjective(ctxOf(w.manager), { planId: drafted.id, kind: 'text', text: 'Conduzir a passagem de turno' });

    const mine = await planFor(ctxOf(w.ana), { personId: w.ana.personId });
    expect(mine.draft).toMatchObject({ id: drafted.id, can: { accept: true, edit: false } });
    await expect(activatePlan(ctxOf(w.manager), { planId: drafted.id }, { expectedVersion: drafted.version })).rejects.toMatchObject({ details: { rule: 'development.person_accepts' } });
    await expect(acceptPlan(ctxOf(w.manager), { planId: drafted.id }, { expectedVersion: drafted.version })).rejects.toMatchObject({ details: { rule: 'development.person_accepts' } });
    const accepted = await expectAuditEvent(w.t, { action: 'performance.development_plan.accepted' }, () => acceptPlan(ctxOf(w.ana), { planId: drafted.id }, { expectedVersion: drafted.version }));
    expect(accepted.state).toBe('active');
    expect((await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active?.objectives.map(item => item.text)).toEqual(['Conduzir a passagem de turno']);
  });

  it('lets the manager activate a plan for a Person without a user account, labelled not seen', async () => {
    const w = await world();
    const drafted = await draftPlan(ctxOf(w.manager), { personId: w.bruno.personId, title: 'Operar a nova prensa' });
    const activated = await expectAuditEvent(w.t, { action: 'performance.development_plan.activated' }, () => activatePlan(ctxOf(w.manager), { planId: drafted.id }, { expectedVersion: drafted.version }));
    expect(activated.state).toBe('active');
    expect((await planFor(ctxOf(w.manager), { personId: w.bruno.personId })).active).toMatchObject({ notSeenByPerson: true, person: { personId: w.bruno.personId } });
  });

  it('completes and cancels, and hides a cancelled plan from the manager', async () => {
    const w = await world();
    const first = await draftPlan(ctxOf(w.ana), { title: 'Primeiro plano' });
    const completed = await expectAuditEvent(w.t, { action: 'performance.development_plan.completed' }, () => completePlan(ctxOf(w.manager), { planId: first.id }, { expectedVersion: first.version }));
    expect(completed.state).toBe('completed');
    await expect(completePlan(ctxOf(w.ana), { planId: first.id }, { expectedVersion: completed.version })).rejects.toMatchObject({ details: { rule: 'development.plan_not_active' } });
    const second = await draftPlan(ctxOf(w.ana), { title: 'Segundo plano' });
    await expect(cancelPlan(ctxOf(w.hr), { planId: second.id }, { expectedVersion: second.version })).rejects.toMatchObject({ code: 'no_access', details: { rule: 'development.person_or_manager' } });
    await expectAuditEvent(w.t, { action: 'performance.development_plan.cancelled' }, () => cancelPlan(ctxOf(w.ana), { planId: second.id }, { expectedVersion: second.version }));
    const mine = await planFor(ctxOf(w.ana), { personId: w.ana.personId });
    expect(mine.past.map(plan => [plan.title, plan.state])).toEqual(expect.arrayContaining([['Primeiro plano', 'completed'], ['Segundo plano', 'cancelled']]));
    expect((await planFor(ctxOf(w.manager), { personId: w.ana.personId })).past.map(plan => plan.state)).toEqual(['completed']);
  });
});

describe('objectives and actions', () => {
  it('checks a competency\'s target level, reads its current level live, and derives a reference objective', async () => {
    const w = await world();
    const plan = await draftPlan(ctxOf(w.ana), { title: 'Comunicação' });
    const competencyId = (await catalogue(w.t.ctx, {}))[0]!.id;
    await expect(saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'competency', competencyId, targetLevel: 9 })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'development.target_level' } });
    await saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'competency', competencyId, targetLevel: 4 });
    await expect(saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'reference', referenceKind: 'fixture.target_job', referenceId: 'job-1' })).rejects.toMatchObject({ details: { rule: 'development.unknown_reference_kind' } });
    const met = new Set<string>();
    removals.push(registerObjectiveReferenceKind({
      key: 'fixture.target_job',
      labelKey: 'huvela.career.target_job',
      picker: 'career.job_picker',
      status: async (_ctx, ref) => ({ met: met.has(ref.ref), label: `Job ${ref.ref}`, href: null }),
    }));
    const reference = await saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'reference', referenceKind: 'fixture.target_job', referenceId: 'job-1' });
    const before = (await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!;
    expect(before.objectives.map(item => [item.kind, item.state])).toEqual([['competency', 'open'], ['reference', 'open']]);
    expect(before.objectives[0]!.competency).toMatchObject({ id: competencyId, targetLevel: 4, currentLevel: null });
    met.add('job-1');
    const after = (await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!;
    expect(after.objectives.find(item => item.id === reference.id)).toMatchObject({ state: 'met', reference: { label: 'Job job-1', available: true } });
    await expect(saveObjective(ctxOf(w.ana), { planId: plan.id, objectiveId: reference.id, state: 'met' }, { expectedVersion: reference.version }))
      .rejects.toMatchObject({ details: { rule: 'development.state_derived' } });
  });

  it('counts progress in words and re-resolves the "manager" owner after a change of reporting line', async () => {
    const w = await world();
    const plan = await draftPlan(ctxOf(w.ana), { title: 'Supervisão' });
    const mine = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'reading', title: 'Ler o manual de segurança', dueOn: days(-2) });
    const theirs = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'project', title: 'Acompanhar uma auditoria', ownerKind: 'manager', dueOn: days(30) });
    await expect(saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'juggling', title: 'x' })).rejects.toMatchObject({ details: { rule: 'development.unknown_kind' } });
    await expectAuditEvent(w.t, { action: 'performance.development_action.progressed' }, () =>
      recordActionProgress(ctxOf(w.ana), { actionId: mine.id, state: 'in_progress', note: 'Metade lida' }, { expectedVersion: mine.version }));
    const view = (await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!;
    expect(view.progress).toEqual({ done: 0, total: 2, overdue: 1 });
    expect(view.actions.find(item => item.id === theirs.id)?.owner).toMatchObject({ kind: 'manager', personId: w.manager.personId });

    moveAna(w, w.chief.relationshipId);
    const asChief = (await planFor(ctxOf(w.chief), { personId: w.ana.personId })).active!;
    expect(asChief.actions.find(item => item.id === theirs.id)?.owner).toMatchObject({ kind: 'manager', personId: w.chief.personId });
    await recordActionProgress(ctxOf(w.chief), { actionId: theirs.id, state: 'done' }, { expectedVersion: theirs.version });
    await expect(planFor(ctxOf(w.manager), { personId: w.ana.personId })).rejects.toMatchObject({ code: 'not_found' });
    await expect(recordActionProgress(ctxOf(w.manager), { actionId: mine.id, state: 'done' })).rejects.toMatchObject({ code: 'not_found' });
    expect((await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!.progress).toEqual({ done: 1, total: 2, overdue: 1 });
  });

  it('lets a named mentor read and update their own actions only', async () => {
    const w = await world();
    const mentor = await w.member('Márcio Mentor');
    const plan = await draftPlan(ctxOf(w.ana), { title: 'Manutenção' });
    const objective = await saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'text', text: 'Dominar a troca de ferramentas' });
    await saveObjective(ctxOf(w.ana), { planId: plan.id, kind: 'text', text: 'Objetivo privado' });
    await expect(saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'mentoring', title: 'x', ownerKind: 'mentor' })).rejects.toMatchObject({ details: { rule: 'development.mentor_required' } });
    const mentored = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'mentoring', title: 'Acompanhar o Márcio na troca', ownerKind: 'mentor', ownerPersonId: mentor.personId, objectiveId: objective.id });
    const other = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'reading', title: 'Ação que o mentor não vê' });

    const seen = await planFor(ctxOf(mentor), { personId: w.ana.personId });
    expect(seen.lens).toBe('mentor');
    expect(seen.active?.actions.map(item => item.id)).toEqual([mentored.id]);
    expect(seen.active?.objectives.map(item => item.text)).toEqual(['Dominar a troca de ferramentas']);
    expect(JSON.stringify(seen)).not.toContain('Objetivo privado');
    await recordActionProgress(ctxOf(mentor), { actionId: mentored.id, state: 'in_progress' }, { expectedVersion: mentored.version });
    await expect(recordActionProgress(ctxOf(mentor), { actionId: other.id, state: 'done' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(saveAction(ctxOf(mentor), { planId: plan.id, kind: 'reading', title: 'x' })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('derives a contributed kind\'s status, reconciles its completion event by reference, and withdraws it with the plan', async () => {
    const w = await world();
    const statuses = new Map<string, 'not_started' | 'in_progress' | 'done'>();
    const added: string[] = [];
    const withdrawn: string[] = [];
    removals.push(registerDevelopmentActionKind({
      key: 'learning.course',
      labelKey: 'huvela.learning.development.course',
      picker: 'learning.course_picker',
      status: async (_ctx, ref) => {
        const state = statuses.get(ref.ref);
        return state ? { state, label: `Curso ${ref.ref}` } : null;
      },
      added: async (_ctx, input) => {
        added.push(input.ref);
      },
      withdrawn: async (_ctx, input) => {
        withdrawn.push(input.ref);
      },
      completion: { event: courseCompleted, refOf: data => data.itemId },
    }));
    const plan = await draftPlan(ctxOf(w.ana), { title: 'Empilhadeira' });
    await expect(saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'learning.course', title: 'Curso de empilhadeira' })).rejects.toMatchObject({ details: { rule: 'development.text_required' } });
    const course = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'learning.course', title: 'Curso de empilhadeira', ref: 'item-forklift' });
    const other = await saveAction(ctxOf(w.ana), { planId: plan.id, kind: 'learning.course', title: 'Curso de 5S', ref: 'item-5s' });
    expect(added).toEqual(['item-forklift', 'item-5s']);
    await expect(recordActionProgress(ctxOf(w.ana), { actionId: course.id, state: 'done' }, { expectedVersion: course.version })).rejects.toMatchObject({ details: { rule: 'development.status_derived' } });

    statuses.set('item-forklift', 'in_progress');
    const live = (await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!;
    expect(live.actions.find(item => item.id === course.id)).toMatchObject({ state: 'in_progress', derived: true, progress: 'cancel', ref: { id: 'item-forklift', label: 'Curso item-forklift' } });

    statuses.delete('item-forklift');
    await announceCompletion(w.t.ctx, { personId: w.ana.personId, itemId: 'item-forklift' });
    await drainOutbox(w.t.ctx);
    const count = (await auditEventsOf(w.t)).filter(event => event.action === 'performance.development_action.completed').length;
    expect(count).toBe(1);
    expect((await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!.actions.find(item => item.id === course.id)).toMatchObject({ state: 'done' });
    await announceCompletion(w.t.ctx, { personId: w.ana.personId, itemId: 'item-forklift' });
    await drainOutbox(w.t.ctx);
    expect((await auditEventsOf(w.t)).filter(event => event.action === 'performance.development_action.completed')).toHaveLength(1);

    const current = (await planFor(ctxOf(w.ana), { personId: w.ana.personId })).active!;
    await cancelPlan(ctxOf(w.ana), { planId: plan.id }, { expectedVersion: current.version });
    expect(withdrawn).toEqual(['item-5s']);
    void other;
  });
});

/** A manager and a report who also read competencies, with a released review of the report rated below the expected level. */
async function releasedBelowExpected(w: World) {
  const permissions = [PERFORMANCE_PARTICIPATE, 'huvela.competencies.view'];
  const lead = await w.member('Lia Líder', { managerId: w.chief.relationshipId, permissions });
  const rita = await w.member('Rita Revisada', { managerId: lead.relationshipId, permissions });
  const versionId = await publishedTemplate(w, 'annual-development');
  const cycleId = await launchedCycle(w, versionId, [rita.relationshipId]);
  const [entry] = await cycleReviews(w.t.ctx, { cycleId });
  const reviewId = entry!.id;
  const selfRater = await formOf(rita, reviewId);
  await submitForm(ctxOf(rita), { raterId: selfRater, answers: answersFor((await form(ctxOf(rita), { raterId: selfRater })).form, 3) });
  const managerRater = await formOf(lead, reviewId);
  await submitForm(ctxOf(lead), { raterId: managerRater, answers: answersFor((await form(ctxOf(lead), { raterId: managerRater })).form, 2) });
  const concluding = await review(ctxOf(lead), { reviewId });
  await submitConclusion(ctxOf(lead), { reviewId, summary: 'Um ano de aprendizado.', decidedRating: concluding.computed?.suggested?.code ?? null }, { expectedVersion: concluding.version });
  const ready = await review(ctxOf(lead), { reviewId });
  await releaseReview(ctxOf(lead), { reviewId }, { expectedVersion: ready.version });
  return { lead, rita, reviewId };
}

describe('a proposal from a released result', () => {
  it('proposes objectives from the review\'s gaps and writes nothing until a person confirms them', async () => {
    const w = await world();
    const { lead, rita, reviewId } = await releasedBelowExpected(w);
    const plans = () => w.t.db.select().from(performanceDevelopmentPlan).where(eq(performanceDevelopmentPlan.organizationId, w.t.organization.id));

    const proposal = await proposeFromResult(ctxOf(rita), { reviewId });
    expect(proposal).toMatchObject({ reviewId, personId: rita.personId, planId: null });
    expect(proposal.objectives).toHaveLength(1);
    expect(proposal.objectives[0]).toMatchObject({ kind: 'competency', targetLevel: 3, assessedLevel: 2, sourceResultVersionId: proposal.resultVersionId });
    expect(await plans()).toHaveLength(0);
    expect((await proposeFromResult(ctxOf(lead), { reviewId })).objectives).toHaveLength(1);
    await expect(proposeFromResult(ctxOf(w.ana), { reviewId })).rejects.toMatchObject({ code: 'not_found' });

    const confirmed = await draftPlan(ctxOf(rita), {
      title: 'A partir da avaliação',
      objectives: proposal.objectives.map(item => ({ kind: item.kind, competencyId: item.competencyId, targetLevel: item.targetLevel, sourceResultVersionId: item.sourceResultVersionId })),
    });
    const [objective] = await w.t.db.select().from(performanceDevelopmentObjective).where(and(eq(performanceDevelopmentObjective.organizationId, w.t.organization.id), eq(performanceDevelopmentObjective.planId, confirmed.id)));
    expect(objective).toMatchObject({ kind: 'competency', targetLevel: 3, sourceResultVersionId: proposal.resultVersionId });
    const view = (await planFor(ctxOf(rita), { personId: rita.personId })).active!;
    expect(view.objectives[0]).toMatchObject({ fromResult: true, competency: { targetLevel: 3, currentLevel: { level: 2 } } });
    expect(await proposeFromResult(ctxOf(rita), { reviewId })).toMatchObject({ planId: confirmed.id, objectives: [] });
    await expect(saveObjective(ctxOf(w.ana), { planId: confirmed.id, kind: 'text', text: 'x' })).rejects.toMatchObject({ code: 'not_found' });
    await expect(draftPlan(ctxOf(w.ana), { title: 'y', objectives: [{ kind: 'competency', competencyId: objective!.competencyId!, targetLevel: 3, sourceResultVersionId: proposal.resultVersionId }] }))
      .rejects.toMatchObject({ details: { rule: 'development.unknown_source' } });
  });
});

describe('the plan travels with the Person', () => {
  it('moves to another relationship in force, and is cancelled when the last one ends', async () => {
    const w = await world();
    const plan = await draftPlan(ctxOf(w.ana), { title: 'Itinerante' });
    const second = w.t.people.addRelationship({ personId: w.ana.personId, legalEntityId: w.legalEntityId, start: SINCE, managerId: w.chief.relationshipId });
    moveAna(w, w.manager.relationshipId, days(-1));
    await expectAuditEvent(w.t, { action: 'performance.development_plan.moved' }, () => placement(w.t.ctx, { personId: w.ana.personId }));
    const [moved] = await w.t.db.select().from(performanceDevelopmentPlan).where(eq(performanceDevelopmentPlan.id, plan.id));
    expect(moved).toMatchObject({ relationshipId: second.relationshipId, state: 'active' });
    expect((await planFor(ctxOf(w.chief), { personId: w.ana.personId })).active?.id).toBe(plan.id);

    w.t.people.addRelationship({ relationshipId: second.relationshipId, personId: w.ana.personId, legalEntityId: w.legalEntityId, start: SINCE, end: days(-1), managerId: w.chief.relationshipId });
    await announceTermination(w.t.ctx, { personId: w.ana.personId, relationshipId: second.relationshipId, legalEntityId: w.legalEntityId, effectiveDate: days(-2) });
    await drainOutbox(w.t.ctx);
    const [ended] = await w.t.db.select().from(performanceDevelopmentPlan).where(eq(performanceDevelopmentPlan.id, plan.id));
    expect(ended).toMatchObject({ state: 'cancelled', cancelReason: 'relationship_ended' });
  });
});
