/**
 * Operation group `opportunities`'s part of the `career` area's demo: `null`, or `{ seed(ctx,
 * story) }` adding this group's facts through entry points, with ids derived from story keys. The
 * area's `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { caseState, decideCase, pendingApprovals } from '../../../kernel/approvals';
import { LocalDate } from '../../../kernel/time';
import { expressInterest, opportunitiesIHost, publishOpportunity, saveOpportunity, select } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.career.opportunities_host'] }, async (as) => {
      const title = 'Oficina de integração de novos colegas';
      if ((await opportunitiesIHost(as, {})).some(row => row.title === title)) return;
      const draft = await saveOpportunity(as, { hostRelationshipId: story.persona('administrator').relationshipId,
        title, description: 'Acompanhar a equipe de Pessoas e testar o roteiro de boas-vindas com os novos colegas.',
        kind: 'shadowing', share: 10, seats: 3, closesOn: story.date({ days: 12 }), startsOn: story.date({ days: 19 }), endsOn: story.date({ days: 33 }) });
      await publishOpportunity(as, { opportunityId: draft.id }, { expectedVersion: draft.version });
    });
    const host = story.persona('hr_generalist');
    const member = story.persona('employee');
    const title = 'Projeto 5S na produção';
    await asPersona(ctx, { story, persona: host.key, permissions: ['huvela.career.opportunities_host'] }, async (as) => {
      if ((await opportunitiesIHost(as, {})).some(row => row.title === title)) return;
      const draft = await saveOpportunity(as, { hostRelationshipId: host.relationshipId, title, description: 'Organizar o posto e documentar as rotinas com a equipe.',
        kind: 'project', share: 20, seats: 2, closesOn: LocalDate.addDays(story.anchor, 14), startsOn: LocalDate.addDays(story.anchor, 21), endsOn: LocalDate.addDays(story.anchor, 111) });
      await publishOpportunity(as, { opportunityId: draft.id }, { expectedVersion: draft.version });
      const expression = await asPersona(ctx, { story, persona: member.key, permissions: ['huvela.career.self'] }, employee =>
        expressInterest(employee, { opportunityId: draft.id, relationshipId: member.relationshipId, note: 'Gostaria de ajudar a organizar a rotina do turno.' }));
      if (!expression) return;
      const chosen = await select(as, { expressionId: expression.id, reason: 'Conhece a rotina do posto.' });
      const caseId = chosen.releaseCaseId;
      if (!caseId) return;
      await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.approvals.decide'] }, async (manager) => {
        if (!(await pendingApprovals(manager, {})).some(step => step.caseId === caseId)) return;
        const state = await caseState(manager, { caseId });
        if (state) await decideCase(manager, { caseId, outcome: 'approved' }, { expectedVersion: state.version });
      });
    });
  },
};
