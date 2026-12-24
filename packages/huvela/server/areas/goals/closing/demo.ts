/**
 * Operation group `closing`'s part of the `goals` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona, at } from '../../../demo';
import { LocalDate, TimeZone } from '../../../kernel/time';
import { requireCycle, writeCycle } from '../cycles/cycles';
import { demoCycleId } from '../cycles/demo';
import { activateGoal, draftGoal, findGoal } from '../plans/goals';
import { postUpdate } from '../updates/updates';
import { sealCycle, submitSelfAssessment, writeSelfAssessment } from './commands';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const goalId = story.id('goals:goal:operador-retrabalho');
    const goal = await findGoal(ctx, goalId);
    if (goal?.ownerPersonId && goal.ownerRelationshipId) {
      await writeSelfAssessment(ctx, {
        goalId,
        proposedOutcome: 'partially_achieved',
        note: {
          worked: 'O roteiro de inspeção ajudou a localizar as causas do retrabalho.',
          didNotWork: 'Uma linha ficou parada durante a troca de ferramenta.',
          learned: 'Reservar tempo para testar o ajuste com a equipe do próximo turno.',
        },
        factors: [{ kind: 'mixed', text: 'O teste dependia da disponibilidade da manutenção.' }],
      }, { personId: goal.ownerPersonId, relationshipId: goal.ownerRelationshipId });
    }
    await sealCycle(ctx, await requireCycle(ctx, demoCycleId(story, 'plant-h2'), { lock: true }));

    const { year } = LocalDate.parts(story.anchor);
    const from = LocalDate.of(year - 1, 11, 1);
    const to = LocalDate.of(year - 1, 12, 31);
    const updateOn = LocalDate.of(year - 1, 12, 10);
    const cycle = await writeCycle(ctx, {
      newId: story.id('goals:cycle:award-demo'), code: `fechamento-premiacao-${year - 1}`, name: 'Meta para premiação de produção',
      startsOn: from, endsOn: to, scope: { kind: 'organization' }, timeZone: TimeZone.parse('America/Manaus'),
      planLockOn: LocalDate.of(year - 1, 12, 1), closingOpensOn: updateOn, settings: { secondAssessment: 'optional' },
    });
    await asPersona(ctx, { story, persona: 'employee', permissions: ['huvela.goals.use'] }, async (as) => {
      const owner = { kind: 'relationship' as const, relationshipId: story.persona('employee').relationshipId };
      const goal = await at(as, from, async (past) => {
        const draft = await draftGoal(past, { cycleId: cycle.id, owner, definition: {
          title: 'Reduzir perdas na troca de lote', keyResults: [{ title: 'Perdas por troca', kind: 'number', direction: 'decrease', startValue: '10', targetValue: '5' }],
        } });
        return activateGoal(past, { goalId: draft.id });
      });
      await at(as, updateOn, async (past) => {
        await postUpdate(past, { goalId: goal.id, asOf: updateOn, readings: [{ keyResultId: goal.keyResults[0]!.id, value: '6' }] });
        await submitSelfAssessment(past, { goalId: goal.id, proposedOutcome: 'partially_achieved', factors: [], note: {
          worked: 'A equipe preparou os insumos antes da parada.', didNotWork: 'A primeira troca ainda gerou descarte.', learned: 'Repetir a conferência no início do turno.',
        } });
      });
    });
    await sealCycle(ctx, await requireCycle(ctx, cycle.id, { lock: true }));
  },
};
