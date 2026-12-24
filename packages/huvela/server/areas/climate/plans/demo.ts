/**
 * Operation group `plans`'s part of the `climate` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { and, asc, eq } from 'drizzle-orm';
import type { DemoStory } from '../../../demo';
import { PERSONA_USER_PREFIX } from '../../../kernel/access';
import { addAction, completeAction } from '../../../kernel/action-plans';
import { type CommandContext, withActor } from '../../../kernel/http';
import { climateRound } from '../rounds/schema';
import { climateSurvey } from '../surveys/schema';
import { activatePlan, closePlan, recordOutcome, savePlan } from './plans';
import { planSources } from './source';

async function seed(loader: CommandContext, story: DemoStory): Promise<void> {
  const owner = story.persona('hr_generalist');
  const ctx = withActor(loader, { kind: 'user', userId: `${PERSONA_USER_PREFIX}${owner.key}`, name: owner.key },
    ['huvela.climate.manage', 'huvela.climate_results.read', 'huvela.climate_plans.manage', 'huvela.self.use']);
  const [lastQuarter] = await ctx.tx.select({ roundId: climateRound.id }).from(climateRound)
    .innerJoin(climateSurvey, and(eq(climateSurvey.organizationId, climateRound.organizationId), eq(climateSurvey.id, climateRound.surveyId)))
    .where(and(eq(climateRound.organizationId, ctx.organization.id), eq(climateSurvey.template, 'pulse'), eq(climateRound.state, 'released')))
    .orderBy(asc(climateRound.opensAt)).limit(1);
  if (!lastQuarter) throw new TypeError('The demo pulse Release is missing');
  const total = (await planSources(ctx, lastQuarter)).find(cell => !cell.group);
  if (!total) throw new TypeError('The demo pulse Release has no readable organization finding');
  const dueOn = story.date({ days: 10 });
  const common = { ownerPersonId: owner.personId, dueOn, visibility: 'organization' } as const;
  const completed = await savePlan(ctx, {
    ...common, source: { ...lastQuarter, cellKey: total.cellKey, kind: 'theme', key: 'communication' },
    title: 'Informar mudanças de turno com antecedência', heard: 'As mudanças de turno nem sempre chegam a tempo.',
    objective: 'Dar tempo para a equipe se organizar.', willDo: 'Publicar a escala com uma semana de antecedência no mural da fábrica.',
  });
  const action = await addAction(ctx, { planId: completed.planId, ownerPersonId: owner.personId, dueOn, title: 'Publicar a nova escala no mural' });
  await activatePlan(ctx, { planId: completed.planId });
  await completeAction(ctx, { actionId: action.actionId });
  await closePlan(ctx, { planId: completed.planId, outcome: 'completed' });
  await recordOutcome(ctx, { planId: completed.planId, outcome: 'no_change' });
  const declined = await savePlan(ctx, {
    ...common, source: { ...lastQuarter, cellKey: total.cellKey, kind: 'theme', key: 'workload' },
    title: 'Alterar o horário das reuniões de turno', heard: 'Há pouco tempo para a passagem de turno.',
    objective: 'Reduzir as interrupções no início do turno.', willDo: 'Avaliar um novo horário para as reuniões de passagem.',
  });
  await activatePlan(ctx, { planId: declined.planId });
  await closePlan(ctx, { planId: declined.planId, outcome: 'not_pursued', reason: 'A equipe preferiu testar um roteiro mais curto no horário atual.' });
  const active = await savePlan(ctx, {
    ...common, source: { ...lastQuarter, cellKey: total.cellKey, kind: 'theme', key: 'communication' },
    title: 'Testar um roteiro curto de passagem de turno', heard: 'Os avisos no mural não esclarecem todas as dúvidas das equipes.',
    objective: 'Melhorar a comunicação entre turnos.', willDo: 'Testar o roteiro na linha de envase e recolher sugestões das equipes.',
  });
  await addAction(ctx, { planId: active.planId, ownerPersonId: owner.personId, dueOn, title: 'Testar o roteiro na linha de envase' });
  await activatePlan(ctx, { planId: active.planId });
}

export const demo = { seed };
