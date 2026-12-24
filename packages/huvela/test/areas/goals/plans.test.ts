/**
 * Goal Cycles, Goal Plans, goals and Key Results through the `goals` entry point (ADR 0110, ADR
 * 0114): a cycle; a goal drafted by its owner and by the manager; restricted and organization
 * visibility, with the colleague projection; a Contributor reaching the goal and nothing else; a
 * Grant holder who cannot read their own `performance` fields through the Grant; collective goals;
 * typed errors and audit events.
 */
import { describe, expect, it } from 'vitest';
import {
  GOALS_MANAGE, GOALS_USE, acknowledgeGoal, activateGoal, cancelGoal, collectiveGoals, cycle, cycles, draftGoal, editGoal, goal, manageAudience, myGoals, personGoals, planForApproval, reassignGoal, saveCycle, submitPlan, withdrawPlan,
} from '../../../server/areas/goals';
import { decideCase } from '../../../server/kernel/approvals';
import { Instant, TimeZone, manualClock } from '../../../server/kernel/time';
import { auditEventsOf, expectAuditEvent, grantFor } from '../../support';
import { day, definition, world } from './world';

describe('a Goal Cycle', () => {
  it('is created by a Goals Steward with the default rules of a cycle, and changed with the version read', async () => {
    const w = await world();
    const input = {
      code: 'fabrica-2027',
      name: 'Fábrica 2027',
      startsOn: day('2027-01-01'),
      endsOn: day('2027-12-31'),
      parentId: null,
      scope: { kind: 'org_unit' as const, unitId: w.units.plant.id },
      timeZone: TimeZone.parse('America/Manaus'),
      planLockOn: day('2027-02-01'),
      closingOpensOn: day('2027-12-01'),
      settings: { updateCadence: 'monthly' as const },
    };
    const created = await expectAuditEvent(w.t, { action: 'goals.cycle.created' }, () => saveCycle(w.steward.user.ctx, input, { idempotencyKey: 'cycle-fabrica-2027' }));
    expect(created).toMatchObject({ phase: 'planning', state: 'open', scope: { kind: 'org_unit', label: 'Fábrica' }, settings: { approval: 'none', updateCadence: 'monthly', graceDays: 3, personGoalVisibility: 'restricted' } });
    await expect(saveCycle(w.steward.user.ctx, { ...input, name: 'Outra' })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'cycle_code_taken' } });
    const renamed = await saveCycle(w.steward.user.ctx, { ...input, id: created.id, name: 'Fábrica Manaus 2027' }, { expectedVersion: created.version });
    expect(renamed).toMatchObject({ name: 'Fábrica Manaus 2027', version: 2, settings: { updateCadence: 'monthly' } });
    await expect(saveCycle(w.steward.user.ctx, { ...input, id: created.id }, { expectedVersion: created.version })).rejects.toMatchObject({ code: 'version_conflict' });
    expect((await cycle(w.ana.user.ctx, { id: created.id })).name).toBe('Fábrica Manaus 2027');
    expect((await cycles(w.ana.user.ctx, {})).map(item => [item.code, item.phase])).toEqual([['fabrica-2027', 'planning'], ['h1-2027', 'planning'], ['q4-2026', 'execution']]);
  });

  it('refuses dates out of order, a parent that does not contain it, and anyone without huvela.goals.manage', async () => {
    const w = await world();
    const base = { code: 'q1-2027', name: 'Q1 2027', startsOn: day('2027-01-01'), endsOn: day('2027-03-31'), scope: { kind: 'organization' as const }, timeZone: TimeZone.parse('America/Sao_Paulo'), planLockOn: day('2027-01-15'), closingOpensOn: day('2027-03-15') };
    await expect(saveCycle(w.steward.user.ctx, { ...base, closingOpensOn: day('2027-01-10') })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'closing_before_lock', issues: [{ path: ['closingOpensOn'] }] } });
    await expect(saveCycle(w.steward.user.ctx, { ...base, parentId: w.q4.id })).rejects.toMatchObject({ details: { rule: 'parent_does_not_contain' } });
    expect((await saveCycle(w.steward.user.ctx, { ...base, parentId: w.h1.id })).parentName).toBe('2027 H1');
    await expect(saveCycle(w.ana.user.ctx, { ...base, code: 'other' })).rejects.toMatchObject({ code: 'no_permission' });
  });
});

describe('a goal in a Goal Plan', () => {
  it('is drafted by its owner, restricted by default, and not measured until a Goal Update', async () => {
    const w = await world();
    const drafted = await expectAuditEvent(w.t, { action: 'goals.goal.drafted', subject: { kind: 'goal', personId: w.ana.personId } }, () =>
      draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: definition('Reduzir o refugo') }, { idempotencyKey: 'ana-refugo' }));
    expect(drafted).toMatchObject({
      view: 'full',
      state: 'draft',
      visibility: 'restricted',
      setBy: 'owner',
      preset: 'okr',
      startsOn: '2027-01-01',
      dueOn: '2027-06-30',
      owner: { kind: 'relationship', relationshipId: w.ana.relationshipId, label: 'Ana Operadora' },
      progress: { value: null, coverage: 0 },
      status: 'not_reported',
      hasKeyResults: true,
      can: { edit: true, activate: true, cancel: true },
    });
    expect(drafted.keyResults).toMatchObject([{ title: 'Refugo da linha 2', kind: 'percentage', direction: 'decrease', startValue: '8', targetValue: '4', source: 'update', measure: { attainment: null, progress: null } }]);
    expect((await auditEventsOf(w.t)).filter(event => event.action === 'goals.plan.created')).toHaveLength(1);
    // The idempotency key gives the same goal back.
    const again = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: definition('Reduzir o refugo') }, { idempotencyKey: 'ana-refugo' });
    expect(again.id).toBe(drafted.id);
    // The owner and the manager see it; a colleague and someone of another unit do not.
    expect((await goal(w.mara.user.ctx, { goalId: drafted.id })).view).toBe('full');
    await expect(goal(w.caio.user.ctx, { goalId: drafted.id })).rejects.toMatchObject({ code: 'not_found' });
    await expect(goal(w.bia.user.ctx, { goalId: drafted.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await myGoals(w.ana.user.ctx, {})).owned.map(item => item.id)).toEqual([drafted.id]);
    expect((await myGoals(w.ana.user.ctx, {})).relationships.map(item => item.relationshipId)).toEqual([w.ana.relationshipId]);
  });

  it('is drafted by the current manager for a report, who may not widen it for them', async () => {
    const w = await world();
    const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
    const set = await draftGoal(w.mara.user.ctx, { cycleId: w.h1.id, owner, definition: definition('Treinar dois operadores') });
    expect(set).toMatchObject({ setBy: 'manager', visibility: 'restricted' });
    expect((await goal(w.ana.user.ctx, { goalId: set.id })).setBy).toBe('manager');
    await expect(draftGoal(w.mara.user.ctx, { cycleId: w.h1.id, owner, definition: definition('Outra'), visibility: 'organization' }))
      .rejects.toMatchObject({ code: 'no_access', details: { rule: 'widen_owner_only' } });
    // Someone who is not the manager drafts nothing for Ana.
    await expect(draftGoal(w.caio.user.ctx, { cycleId: w.h1.id, owner, definition: definition('Alheia') })).rejects.toMatchObject({ code: 'no_access' });
    // The owner widens it; colleagues then see the colleague projection, without Contributors or actions.
    const widened = await manageAudience(w.ana.user.ctx, { goalId: set.id, visibility: 'organization' }, { expectedVersion: set.version });
    expect(widened.visibility).toBe('organization');
    const seen = await goal(w.caio.user.ctx, { goalId: set.id });
    expect(seen).toMatchObject({ view: 'colleague', title: 'Treinar dois operadores', contributors: [], setBy: null, can: { edit: false, manageAudience: false } });
    expect(seen.keyResults[0]!.measure).not.toBeNull();
    // The manager narrows it again.
    const narrowed = await manageAudience(w.mara.user.ctx, { goalId: set.id, visibility: 'restricted' }, { expectedVersion: widened.version });
    expect(narrowed.visibility).toBe('restricted');
    await expect(goal(w.caio.user.ctx, { goalId: set.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('is reached by a Contributor and a Reporter through the Involvement Rule, and nothing else is', async () => {
    const w = await world();
    const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
    const shared = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner, definition: definition('Linha 2 sem refugo') });
    const other = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner, definition: definition('Meta pessoal') });
    const changed = await expectAuditEvent(w.t, { action: 'goals.goal.audience_changed' }, () => manageAudience(w.ana.user.ctx, {
      goalId: shared.id,
      contributors: [{ relationshipId: w.caio.relationshipId }],
      reporters: [{ keyResultId: shared.keyResults[0]!.id, relationshipId: w.bia.relationshipId }],
    }, { expectedVersion: shared.version }));
    expect(changed.contributors).toEqual([{ relationshipId: w.caio.relationshipId, unitId: null, label: 'Caio Colega' }]);
    expect(changed.keyResults[0]!.reporter).toMatchObject({ relationshipId: w.bia.relationshipId, name: 'Bia Vendas' });
    expect((await goal(w.caio.user.ctx, { goalId: shared.id })).view).toBe('full');
    expect((await goal(w.bia.user.ctx, { goalId: shared.id })).view).toBe('full');
    await expect(goal(w.caio.user.ctx, { goalId: other.id })).rejects.toMatchObject({ code: 'not_found' });
    expect((await myGoals(w.caio.user.ctx, {})).involved.map(item => item.id)).toEqual([shared.id]);
    expect((await personGoals(w.caio.user.ctx, { personId: w.ana.personId })).map(item => item.id)).toEqual([shared.id]);
    // A Contributor may read, not change.
    await expect(editGoal(w.caio.user.ctx, { goalId: shared.id, definition: definition('Mudada') })).rejects.toMatchObject({ code: 'no_access' });
    // Removed, they no longer reach it.
    await manageAudience(w.ana.user.ctx, { goalId: shared.id, contributors: [] }, { expectedVersion: changed.version });
    await expect(goal(w.caio.user.ctx, { goalId: shared.id })).rejects.toMatchObject({ code: 'not_found' });
  });

  it('gives a Grant holder no read of their own goal through the Grant, and others\' goals in full', async () => {
    const w = await world();
    const holder = await w.person('Gil Grant', { managerId: w.mara.relationshipId, permissions: [GOALS_MANAGE] });
    await grantFor(w.t, holder.user, { capabilities: [GOALS_MANAGE], dataClasses: ['directory', 'employment', 'performance'] });
    const own = await draftGoal(w.mara.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: holder.relationshipId }, definition: definition('Meta do Gil') });
    const anas = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: definition('Meta da Ana') });
    await expect(goal(holder.user.ctx, { goalId: own.id })).rejects.toMatchObject({ code: 'not_found' });
    expect(await personGoals(holder.user.ctx, { personId: holder.personId })).toEqual([]);
    expect((await goal(holder.user.ctx, { goalId: anas.id })).view).toBe('full');
    // With huvela.goals.use the self rule gives the person their own goal.
    holder.user.session.grant(GOALS_USE);
    expect((await goal(holder.user.ctx, { goalId: own.id })).title).toBe('Meta do Gil');
  });

  it('is never an individual goal of a contractor', async () => {
    const w = await world();
    await expect(draftGoal(w.steward.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.kim.relationshipId }, definition: definition('Entregas') }))
      .rejects.toMatchObject({ code: 'domain_rule_violated', details: { rule: 'no_performance_trait' } });
    const anas = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: definition('Meta da Ana') });
    await expect(manageAudience(w.ana.user.ctx, { goalId: anas.id, contributors: [{ relationshipId: w.kim.relationshipId }] }, { expectedVersion: anas.version }))
      .rejects.toMatchObject({ details: { rule: 'no_performance_trait' } });
    // On a collective goal a contractor may contribute.
    const unit = await draftGoal(w.steward.user.ctx, { cycleId: w.h1.id, owner: { kind: 'org_unit', unitId: w.units.production.id }, definition: definition('Produção sem refugo') });
    const added = await manageAudience(w.steward.user.ctx, { goalId: unit.id, contributors: [{ relationshipId: w.kim.relationshipId }] }, { expectedVersion: unit.version });
    expect(added.contributors.map(item => item.relationshipId)).toEqual([w.kim.relationshipId]);
  });
});

describe('collective goals', () => {
  it('take the Unit Head as Accountable, are seen by the unit when restricted and by everyone when organization-visible', async () => {
    const w = await world();
    const unitGoal = await draftGoal(w.steward.user.ctx, {
      cycleId: w.q4.id,
      owner: { kind: 'org_unit', unitId: w.units.production.id },
      definition: definition('Refugo da produção abaixo de 4%'),
      visibility: 'restricted',
    });
    expect(unitGoal).toMatchObject({ setBy: 'steward', accountable: { relationshipId: w.mara.relationshipId, name: 'Mara Gestora' }, owner: { label: 'Produção' } });
    const company = await draftGoal(w.steward.user.ctx, {
      cycleId: w.q4.id,
      owner: { kind: 'organization' },
      definition: { title: 'Crescer com segurança' },
      accountableRelationshipId: w.bia.relationshipId,
    });
    expect(company).toMatchObject({ visibility: 'organization', hasKeyResults: false, progress: { value: null } });
    await expect(draftGoal(w.steward.user.ctx, { cycleId: w.q4.id, owner: { kind: 'organization' }, definition: { title: 'Sem responsável' } }))
      .rejects.toMatchObject({ details: { rule: 'accountable_required' } });
    expect((await collectiveGoals(w.caio.user.ctx, { cycleId: w.q4.id })).map(item => item.title)).toEqual(['Refugo da produção abaixo de 4%', 'Crescer com segurança']);
    expect((await collectiveGoals(w.bia.user.ctx, { cycleId: w.q4.id })).map(item => item.title)).toEqual(['Crescer com segurança']);
    expect((await collectiveGoals(w.steward.user.ctx, { cycleId: w.q4.id, unitId: w.units.plant.id })).map(item => item.title)).toEqual(['Refugo da produção abaixo de 4%']);
    // The Unit Head may edit the unit's draft; a member may not.
    expect((await goal(w.mara.user.ctx, { goalId: unitGoal.id })).can.edit).toBe(true);
    expect((await goal(w.caio.user.ctx, { goalId: unitGoal.id })).can.edit).toBe(false);
    const moved = await expectAuditEvent(w.t, { action: 'goals.goal.reassigned' }, () =>
      reassignGoal(w.steward.user.ctx, { goalId: company.id, accountableRelationshipId: w.mara.relationshipId, reason: 'A diretoria mudou.' }, { expectedVersion: company.version }));
    expect(moved.accountable?.relationshipId).toBe(w.mara.relationshipId);
  });
});

describe('the life cycle and its typed errors', () => {
  it('captures the definition in force at the cycle lock, keeping it after a backdated Correction', async () => {
    const clock = manualClock(Instant.parse('2027-01-20T15:00:00Z'));
    const w = await world({ clock });
    const draft = await draftGoal(w.ana.user.ctx, { cycleId: w.h1.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: { title: 'Primeira versão' } });
    const plan = draft.plan!;
    await submitPlan(w.ana.user.ctx, { planId: plan.id }, { expectedVersion: plan.version });
    const active = await goal(w.ana.user.ctx, { goalId: draft.id });
    expect(active.baseline).toBeNull();
    const edit = await editGoal(w.ana.user.ctx, { goalId: draft.id, definition: { title: 'Versão no fechamento' } }, { expectedVersion: active.version });
    expect(edit.outcome).toBe('edited');
    clock.set(Instant.parse('2027-02-01T15:00:00Z'));
    expect((await goal(w.ana.user.ctx, { goalId: draft.id })).baseline).toMatchObject({ capturedOn: '2027-01-31', definition: { title: 'Versão no fechamento' } });
    const correction = await editGoal(w.ana.user.ctx, { goalId: draft.id, definition: { title: 'Versão corrigida' }, kind: 'correction', effectiveOn: day('2027-01-30'), reason: 'Título incorreto.' }, { expectedVersion: edit.goal.version });
    expect(correction.goal).toMatchObject({ title: 'Versão corrigida', baseline: { definition: { title: 'Versão no fechamento' } } });
  });

  it('keeps a submitted definition unchanged until approval and allows the owner to withdraw and resubmit', async () => {
    const w = await world();
    w.mara.user.session.grant('huvela.approvals.decide');
    const gated = await saveCycle(w.steward.user.ctx, {
      code: 'cycle-approval', name: 'Com aprovação', scope: { kind: 'organization' }, timeZone: TimeZone.parse('America/Sao_Paulo'),
      startsOn: day('2026-10-01'), endsOn: day('2026-12-31'), planLockOn: day('2026-10-15'), closingOpensOn: day('2026-12-15'),
      settings: { approval: 'on_activation_and_change', goalWeights: true },
    });
    const draft = await draftGoal(w.mara.user.ctx, { cycleId: gated.id, owner: { kind: 'relationship', relationshipId: w.ana.relationshipId }, definition: { title: 'Meta atribuída', weight: '1' } });
    const planId = draft.plan!.id;
    const first = await submitPlan(w.ana.user.ctx, { planId }, { expectedVersion: draft.plan!.version });
    if (first.outcome !== 'submitted') throw new Error('Expected an approval case');
    expect((await planForApproval(w.mara.user.ctx, { planId })).snapshot.goals).toMatchObject([{ definition: { title: 'Meta atribuída', weight: '1' } }]);
    await expect(planForApproval(w.caio.user.ctx, { planId })).rejects.toMatchObject({ code: 'not_found' });
    const withdrawn = await withdrawPlan(w.ana.user.ctx, { planId }, { expectedVersion: first.version });
    await expect(planForApproval(w.mara.user.ctx, { planId })).rejects.toMatchObject({ code: 'not_found' });
    const second = await submitPlan(w.ana.user.ctx, { planId }, { expectedVersion: withdrawn.version });
    if (second.outcome !== 'submitted') throw new Error('Expected an approval case');
    await expect(decideCase(w.mara.user.ctx, { caseId: first.caseId, outcome: 'approved' })).rejects.toBeTruthy();
    await expectAuditEvent(w.t, { action: 'goals.plan.approved' }, () => decideCase(w.mara.user.ctx, { caseId: second.caseId, outcome: 'approved' }));
    const active = await goal(w.ana.user.ctx, { goalId: draft.id });
    expect(active).toMatchObject({ state: 'active', title: 'Meta atribuída', acknowledgement: { canAcknowledge: true } });
    await expect(acknowledgeGoal(w.mara.user.ctx, { goalId: draft.id })).rejects.toMatchObject({ code: 'no_access' });
    const seen = await expectAuditEvent(w.t, { action: 'goals.goal.acknowledged' }, () => acknowledgeGoal(w.ana.user.ctx, {
      goalId: draft.id, disagreement: 'O prazo precisa de ajuste.',
    }, { expectedVersion: active.version }));
    expect(seen.acknowledgement).toMatchObject({ disagreement: 'O prazo precisa de ajuste.', canAcknowledge: false });
    const proposal = await editGoal(w.ana.user.ctx, { goalId: draft.id, definition: { title: 'Meta atribuída', weight: '1', ambition: 'aspirational' }, reason: 'Mudou a capacidade da equipe.' }, { expectedVersion: seen.version });
    expect(proposal).toMatchObject({ outcome: 'revision_pending', goal: { ambition: 'committed' } });
  });

  it('activates a draft where the cycle asks for no approval, flagged when after the plan lock, and then needs a revision to change', async () => {
    const w = await world();
    const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
    const late = await draftGoal(w.ana.user.ctx, { cycleId: w.q4.id, owner, definition: definition('Meta tardia') });
    const edited = await editGoal(w.ana.user.ctx, { goalId: late.id, definition: { ...definition('Meta tardia, revista'), keyResults: [] } }, { expectedVersion: late.version });
    expect(edited).toMatchObject({ outcome: 'edited', goal: { title: 'Meta tardia, revista', keyResults: [] } });
    await expect(editGoal(w.ana.user.ctx, { goalId: late.id, definition: definition('De novo') }, { expectedVersion: late.version })).rejects.toMatchObject({ code: 'version_conflict' });
    const active = await expectAuditEvent(w.t, { action: 'goals.goal.activated' }, () => activateGoal(w.ana.user.ctx, { goalId: late.id }, { expectedVersion: edited.goal.version }));
    expect(active).toMatchObject({ state: 'active', addedAfterLock: true, activatedOn: '2026-11-14', baseline: { capturedOn: '2026-11-14', definition: { title: 'Meta tardia, revista' } }, can: { edit: true, activate: false } });
    await expect(editGoal(w.ana.user.ctx, { goalId: late.id, definition: definition('Depois da trava') }, { expectedVersion: active.version }))
      .rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    const revised = await expectAuditEvent(w.t, { action: 'goals.goal.revised' }, () => editGoal(w.ana.user.ctx, {
      goalId: late.id,
      definition: { title: 'Corrigir o título' },
      kind: 'correction',
      reason: 'O título original tinha um erro.',
    }, { expectedVersion: active.version }));
    expect(revised).toMatchObject({ outcome: 'revised', goal: {
      title: 'Corrigir o título',
      baseline: { definition: { title: 'Meta tardia, revista' } },
      revisions: [{ kind: 'correction', reason: 'O título original tinha um erro.' }],
    } });
    await expect(cancelGoal(w.ana.user.ctx, { goalId: late.id, reason: ' ' }, { expectedVersion: active.version })).rejects.toMatchObject({ code: 'invalid_input', details: { rule: 'reason_required' } });
    const cancelled = await expectAuditEvent(w.t, { action: 'goals.goal.cancelled' }, () =>
      cancelGoal(w.ana.user.ctx, { goalId: late.id, reason: 'A linha foi desativada.' }, { expectedVersion: revised.goal.version }));
    expect(cancelled).toMatchObject({ state: 'cancelled', cancelledOn: '2026-11-14', cancelReason: 'A linha foi desativada.' });
    expect((await myGoals(w.ana.user.ctx, {})).owned).toEqual([]);
  });

  it('refuses approval-gated activation, confidential goals and named viewers, not supported yet, and an invalid definition by field', async () => {
    const w = await world();
    const gated = await saveCycle(w.steward.user.ctx, {
      code: 'q1-2027',
      name: 'Q1 2027',
      startsOn: day('2027-01-01'),
      endsOn: day('2027-03-31'),
      scope: { kind: 'organization' },
      timeZone: TimeZone.parse('America/Sao_Paulo'),
      planLockOn: day('2027-01-15'),
      closingOpensOn: day('2027-03-15'),
      settings: { approval: 'on_activation' },
    });
    const owner = { kind: 'relationship' as const, relationshipId: w.ana.relationshipId };
    const draft = await draftGoal(w.ana.user.ctx, { cycleId: gated.id, owner, definition: definition('Com aprovação') });
    expect(draft.can.activate).toBe(false);
    await expect(activateGoal(w.ana.user.ctx, { goalId: draft.id }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'approval_required' } });
    await expect(manageAudience(w.ana.user.ctx, { goalId: draft.id, visibility: 'confidential' }, { expectedVersion: draft.version })).rejects.toMatchObject({ code: 'no_access' });
    await expect(manageAudience(w.ana.user.ctx, { goalId: draft.id, namedViewers: [w.caio.relationshipId] }, { expectedVersion: draft.version })).rejects.toMatchObject({ details: { rule: 'named_viewers_confidential_only' } });
    await expect(draftGoal(w.ana.user.ctx, {
      cycleId: gated.id,
      owner,
      definition: { title: '', keyResults: [{ title: 'Receita', kind: 'currency', direction: 'increase', startValue: '10', targetValue: '5', currency: 'BRL' }] },
    })).rejects.toMatchObject({
      code: 'invalid_input',
      details: { issues: [{ path: ['definition', 'title'], code: 'goal_title' }, { path: ['definition', 'keyResults', 0, 'targetValue'], code: 'target_against_direction' }] },
    });
    await expect(goal(w.ana.user.ctx, { goalId: w.h1.id })).rejects.toMatchObject({ code: 'not_found' });
  });
});
