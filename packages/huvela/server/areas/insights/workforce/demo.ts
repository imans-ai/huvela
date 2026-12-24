/**
 * Operation group `workforce`'s part of the `insights` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { caseState, decideCase, reassignStep } from '../../../kernel/approvals';
import type { CommandContext } from '../../../kernel/http';
import { LocalDate } from '../../../kernel/time';
import { orgSettings } from '../../org';
import { PLAN_VIEW, WORKFORCE_VIEW, createPlannedPositions, workforceBridge } from './index';
import { workforceDemoBudget } from './ports';

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory) {
    const seedBudget = workforceDemoBudget();
    if (!seedBudget) return;
    const legalEntityId = story.legalEntity('legal-entity:taruvel-industria').id;
    const technology = story.unit('unit:technology').id;
    const maintenance = story.unit('unit:maintenance').id;
    const year = Number(story.date({}).slice(0, 4));
    const current = LocalDate.startOfMonth(story.date({}));
    const saved = await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.people_budget.manage', 'huvela.compensation_planning.read', 'huvela.approvals.manage'] }, async (admin) => {
      const base = { legalEntityId, currency: 'BRL', amount: null } as const;
      const lines = Array.from({ length: 12 }, (_, index) => LocalDate.addMonths(LocalDate.parse(`${year}-01-01`), index)).flatMap(month => [
        { ...base, keyId: maintenance, month, kind: 'existing' as const, plannedFte: '1' },
        { ...base, keyId: technology, month, kind: 'existing' as const, plannedFte: '9' },
        ...(month === current ? [{ ...base, keyId: technology, month, kind: 'addition' as const, plannedFte: '1', jobId: story.job('job:software-developer').id }] : []),
      ]);
      const { caseId, versionId } = await seedBudget(admin, { year, name: 'Plano de quadro — Manutenção e Tecnologia', axis: 'unit', lines });
      const state = await caseState(admin, { caseId });
      if (!state?.blocked) return { caseId, versionId, reassign: false };
      await reassignStep(admin, { caseId, personId: story.persona('hr_generalist').personId, reason: 'Revisão do quadro anual por RH.' }, { expectedVersion: state.version });
      return { caseId, versionId, reassign: true };
    });
    if (!saved) return;
    const state = await caseState(ctx, { caseId: saved.caseId });
    if (state?.state === 'pending') {
      await asPersona(ctx, { story, persona: saved.reassign ? 'hr_generalist' : 'administrator', permissions: ['huvela.approvals.decide'] }, as => decideCase(as, {
        caseId: saved.caseId, outcome: 'approved', comment: 'Quadro anual revisado.',
      }, { expectedVersion: state.version }));
    }
    if (!(await orgSettings(ctx, {})).positionManagement) return;
    await asPersona(ctx, { story, persona: 'administrator', permissions: [WORKFORCE_VIEW, PLAN_VIEW, 'huvela.org.manage'] }, async (admin) => {
      const scope = { kind: 'legal_entity', id: legalEntityId } as const;
      const bridge = await workforceBridge(admin, { month: current, scope });
      const lineIds = bridge.positionLines.map(({ id }) => id);
      if (bridge.versionId === saved.versionId && lineIds.length) await createPlannedPositions(admin, { month: current, scope, versionId: saved.versionId, lineIds });
    });
  },
};
