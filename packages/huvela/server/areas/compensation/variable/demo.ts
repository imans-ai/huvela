/**
 * Operation group `variable`'s part of the `compensation` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { asPersona, type DemoStory } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess, listProfiles } from '../../../kernel/access';
import { caseState, caseTrail, decideCase, reassignStep } from '../../../kernel/approvals';
import { storeDocument } from '../../../kernel/documents';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { LocalDate } from '../../../kernel/time';
import { deliver } from './delivery';
import { publishPlanVersion, recordResults, saveInstrument, savePlan } from './plans';
import { calculateRun, submitRun } from './runs';
import { nominateSpot, saveSpotBudget } from './spot';

async function decide(ctx: CommandContext, story: DemoStory, caseId: Id, requester: 'administrator' | 'manager' = 'administrator'): Promise<void> {
  for (let step = 0; step < 6; step++) {
    const state = await caseState(ctx, { caseId });
    if (state?.state !== 'pending') return;
    if (state.blocked) {
      await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.approvals.manage'] }, as => reassignStep(as, { caseId, personId: story.persona('hr_generalist').personId, reason: 'Revisão de remuneração do grupo fictício.' }, { expectedVersion: state.version }));
      continue;
    }
    let acted = false;
    for (const persona of ['hr_generalist', 'payroll_analyst', 'payroll_approver', 'administrator'] as const) {
      try {
        await asPersona(ctx, { story, persona, permissions: ['huvela.approvals.decide'] }, as => decideCase(as, { caseId, outcome: 'approved' }, { expectedVersion: state.version }));
        acted = true;
        break;
      }
      catch (error) {
        if (!(error instanceof HuvelaError) || !['no_permission', 'no_access', 'domain_rule_violated'].includes(error.code)) throw error;
      }
    }
    if (!acted) {
      const trail = await asPersona(ctx, { story, persona: requester, permissions: ['huvela.approvals.view'] }, as => caseTrail(as, { caseId }));
      const pending = trail?.steps.find(item => item.state === 'pending');
      if (!pending) return;
      await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.approvals.manage'] }, as => reassignStep(as, { caseId, stepId: pending.id, personId: story.persona('hr_generalist').personId, reason: 'Aprovação substituta no cenário fictício.' }, { expectedVersion: state.version }));
    }
  }
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    const period = { from: story.date({ months: -6 }), to: story.date({ days: -15 }) };
    const payment = story.date({ days: -1 });
    const entity = story.legalEntity('legal-entity:taruvel-industria').id;
    const commercial = story.unit('unit:sales').id;
    const seller = story.relationships.find(row => row.legalEntityId === entity && row.unitId === commercial && row.start <= period.to && !row.end);
    const manager = story.persona('manager');
    const reports = [];
    for (const row of story.relationships.filter(row => row.legalEntityId === entity && row.start <= payment && (!row.end || payment <= row.end))) {
      if ((await people(ctx).managerOf(ctx, { relationshipId: row.id, on: payment })).relationshipId === manager.relationshipId) reports.push(row);
    }
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.variable_pay.manage', 'huvela.variable_pay.deliver', 'huvela.compensation.read', 'huvela.compensation.export', 'huvela.documents.manage', 'huvela.access.view', 'huvela.access.manage', 'huvela.goals.manage'] }, async (as) => {
      const { year } = LocalDate.parts(story.anchor);
      const goalPeriod = { from: LocalDate.of(year - 1, 11, 1), to: LocalDate.of(year - 1, 12, 31) };
      const goalsReader = await createProfile(as, { name: 'Leitura de metas para premiação fictícia', capabilities: ['huvela.goals.manage', 'huvela.variable_pay.manage', 'huvela.compensation.read'], dataClasses: ['employment', 'performance', 'compensation'] });
      await grantAccess(as, { userId: `${PERSONA_USER_PREFIX}hr_generalist`, profileId: goalsReader.id, legalEntityIds: [entity], reason: 'Consulta dos resultados para a premiação fictícia.' });
      const bonus = await savePlan(as, { name: 'Bônus por meta de produção', legalEntityId: entity, kind: 'bonus', currency: 'BRL', payElementClass: 'bonus' });
      const bonusVersion = await publishPlanVersion(as, { planId: bonus.id, terms: {
        period: goalPeriod, payments: [LocalDate.of(year, 2, 15)], proration: 'none', excludeLeavers: true,
        eligibility: [{ kind: 'job', values: [story.id('job:production-operator')] }], target: { amount: '1000' },
        shape: { kind: 'target_x_curve', cap: '1', measures: [{ code: 'production', source: 'goals', weight: '1', curve: [{ at: '0', payout: '0' }, { at: '1', payout: '1' }] }] },
      } });
      await decide(ctx, story, bonusVersion.approvalCaseId);
      if ((await caseState(ctx, { caseId: bonusVersion.approvalCaseId }))?.state === 'approved') {
        await asPersona(ctx, { story, persona: 'hr_generalist', permissions: ['huvela.variable_pay.manage', 'huvela.goals.manage', 'huvela.compensation.read'] }, reader =>
          calculateRun(reader, { versionId: bonusVersion.id, installment: 1 }));
      }
      if (seller) {
        const plan = await savePlan(as, { name: 'Comissões de vendas', legalEntityId: entity, kind: 'commission', currency: 'BRL', payElementClass: 'commission' });
        const version = await publishPlanVersion(as, { planId: plan.id, terms: { period, payments: [payment], eligibility: [], proration: 'none', shape: { kind: 'imported_amount' } } });
        await decide(ctx, story, version.approvalCaseId);
        if ((await caseState(ctx, { caseId: version.approvalCaseId }))?.state === 'approved') {
          await recordResults(as, { versionId: version.id, results: [{ measure: 'amount', scopeRef: seller.id, value: '725.30', source: 'import', evidence: 'Fechamento comercial fictício.' }] });
          await calculateRun(as, { versionId: version.id, installment: 1 });
        }
      }
      const plr = await savePlan(as, { name: 'PLR — Produção Manaus', legalEntityId: entity, kind: 'profit_sharing', currency: 'BRL', payElementClass: 'profit_sharing' });
      const document = async (title: string, key: string) => storeDocument(as, {
        type: 'other', title, id: story.id(`compensation:variable:${key}`), legalEntityId: entity, dataClass: 'compensation',
        file: { name: `${key}.html`, bytes: new TextEncoder().encode('<p>Documento demonstrativo, sem validade jurídica.</p>'), generated: 'text/html' },
      });
      const rules = await document('Regras da PLR — demonstração', 'plr-rules');
      const filing = await document('Arquivamento sindical fictício', 'plr-filing');
      const agreement = await saveInstrument(as, { planId: plr.id, instrument: {
        ...period, kind: 'joint_committee', parties: ['Taruvel Indústria', 'Comissão de empregados'], signedOn: period.from,
        unionRepresentative: 'Célia Moura (fictícia)', rulesDocument: rules.id, filingEvidence: filing.id,
      } });
      const version = await publishPlanVersion(as, { planId: plr.id, instrumentId: agreement.id, terms: {
        period, payments: [payment, story.date({ months: 4 })], proration: 'months',
        eligibility: [{ kind: 'unit', values: [story.unit('unit:production').id], descendants: false }, { kind: 'relationship_kind', values: ['employee'] }],
        shape: { kind: 'pool_distribution', amount: '24000', split: 'equal' },
      } });
      await decide(ctx, story, version.approvalCaseId);
      if ((await caseState(ctx, { caseId: version.approvalCaseId }))?.state === 'approved') {
        const run = await calculateRun(as, { versionId: version.id, installment: 1 });
        const submitted = await submitRun(as, { runId: run.id }, { expectedVersion: run.version });
        if (submitted.approvalCaseId) {
          await decide(ctx, story, submitted.approvalCaseId);
          if ((await caseState(ctx, { caseId: submitted.approvalCaseId }))?.state === 'approved') await deliver(as, { runId: run.id, channel: 'export' });
        }
      }
      const budgets = new Map<Id, Id>();
      const profile = (await listProfiles(as, {})).find(item => item.key === 'manager');
      if (profile && reports.length) await grantAccess(as, { userId: `${PERSONA_USER_PREFIX}manager`, profileId: profile.id, legalEntityIds: [entity], reason: 'Indicações de premiação da unidade de produção.' });
      for (const [index, report] of reports.slice(0, 2).entries()) {
        let budgetId = budgets.get(report.unitId);
        if (!budgetId) {
          const budget = await saveSpotBudget(as, { unitId: report.unitId, legalEntityId: entity, year: Number(payment.slice(0, 4)), currency: 'BRL', amount: '1800' });
          budgetId = budget.id;
          budgets.set(report.unitId, budgetId);
        }
        const nomination = await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.variable_pay.nominate'] }, nom => nominateSpot(nom, {
          budgetId, relationshipId: report.id, nominatorRelationshipId: manager.relationshipId, amount: index === 0 ? '450' : '300',
          reason: index === 0 ? 'Melhorou o preparo da linha para a troca de turno.' : 'Ajudou a equipe a concluir o inventário de materiais.', payment, payElementClass: 'spot_award',
        }));
        if (index === 0 && nomination?.approvalCaseId) await decide(ctx, story, nomination.approvalCaseId, 'manager');
      }
    });
  },
};
