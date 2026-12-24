/**
 * Operation group `plans`'s part of the `succession` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { LocalDate } from '../../../kernel/time';
import { closeReview, confirmNomination, decideMembership, declarePlan, nominate, planReview, proposeExitRisk, proposeMembership, proposePlan, recordExitRisk, savePool } from '..';

const permissions = ['huvela.succession.read', 'huvela.succession.manage', 'huvela.talent.read', 'huvela.talent.manage'] as const;

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const profile = (await listProfiles(ctx, {})).find(row => row.key === 'succession.planner');
    if (!profile) throw new Error('The demo needs the Succession Planner profile');
    await grantAccess(ctx, { profileId: profile.id, userId: `${PERSONA_USER_PREFIX}administrator`,
      justification: 'Acompanhar a sucessão no grupo.', reason: 'Preparar os planos de sucessão do grupo.' });
    const nominees = await asPersona(ctx, { story, persona: 'administrator', permissions: [...permissions, 'huvela.access.view', 'huvela.access.manage'] }, async (planner) => {
      const plant = story.relationship('relationship:plant-manager');
      const maintenance = story.relationship('relationship:maintenance-coordinator');
      if (!plant.unitId || !plant.jobId || !maintenance.unitId || !maintenance.jobId) return null;
      const reviewBy = LocalDate.addMonths(story.anchor, 12);
      const first = await declarePlan(planner, { post: { kind: 'job_in_unit', unitId: plant.unitId, jobId: plant.jobId },
        criteria: ['impact'], rationale: 'Garantir a continuidade da operação da fábrica.', reviewBy });
      await declarePlan(planner, { post: { kind: 'job_in_unit', unitId: maintenance.unitId, jobId: maintenance.jobId },
        criteria: ['hard_to_replace'], rationale: 'Manter a coordenação da manutenção industrial.', reviewBy });
      const successor = story.relationship('relationship:production-coordinator');
      const selected = await nominate(planner, { planId: first.id, relationshipId: successor.id, readiness: 'ready_1_2_years',
        emergencyCover: true, justification: 'Já coordena as rotinas da produção nos dois turnos.', reviewBy });
      const pool = await savePool(planner, { unitId: plant.unitId, ownerRelationshipId: successor.id,
        name: 'Liderança de operações', purpose: 'Preparar a continuidade da liderança industrial.', reviewBy });
      for (const key of ['shift-leader-day', 'shift-leader-night', 'maintenance-technician-acting']) {
        const row = await proposeMembership(planner, { poolId: pool.id, relationshipId: story.relationship(`relationship:${key}`).id,
          justification: 'Experiência na coordenação das rotinas da fábrica.' });
        await decideMembership(planner, { membershipId: row.id, accept: true });
      }
      const review = await planReview(planner, { unitIds: [plant.unitId], date: LocalDate.addDays(story.anchor, -7) });
      await recordExitRisk(planner, { relationshipId: plant.id, level: 'high', impact: 'high', reasons: ['growth'],
        note: 'Oportunidades de progressão ainda em discussão.', reviewBy: LocalDate.addDays(story.anchor, 20), reviewId: review.id });
      await closeReview(planner, { reviewId: review.id }, { expectedVersion: 2 });
      await grantAccess(planner, { profileId: profile.id, userId: `${PERSONA_USER_PREFIX}hr_generalist`, unitIds: [plant.unitId],
        justification: 'A revisão é restrita à fábrica e às unidades subordinadas.', reason: 'Revisão da sucessão da fábrica de Manaus.' });
      return selected;
    });
    if (nominees) await asPersona(ctx, { story, persona: 'hr_generalist', permissions }, planner => confirmNomination(planner, { nominationId: nominees.id }));
    await asPersona(ctx, { story, persona: 'manager', permissions: ['huvela.succession.propose'] }, manager =>
      proposeExitRisk(manager, { relationshipId: story.relationship('relationship:shift-leader-day').id, level: 'medium', impact: 'high',
        reasons: ['growth'], note: 'Conversar sobre os próximos passos na liderança de turno.' }));
    await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.succession.propose'] }, administrator =>
      proposePlan(administrator, { post: { kind: 'job_in_unit', unitId: story.unit('unit:people').id, jobId: story.job('job:coordinator').id },
        criteria: ['impact'], rationale: 'Preparar uma cobertura para a coordenação de Pessoas e Folha durante períodos de ausência.',
        reviewBy: LocalDate.addMonths(story.anchor, 6) }));
  },
};
