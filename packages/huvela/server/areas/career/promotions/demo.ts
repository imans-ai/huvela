/**
 * Operation group `promotions`'s part of the `career` area's demo: `null`, or `{ seed(ctx, story)
 * }` adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, createProfile, grantAccess } from '../../../kernel/access';
import { publishRouteVariant } from '../../../kernel/approvals';
import { LocalDate } from '../../../kernel/time';
import { nominate, nominations, saveConditions, submitNomination } from './index';

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const administrator = story.persona('administrator');
    const approver = story.persona('hr_generalist');
    const candidate = story.persona('payroll_analyst');
    const relationship = story.relationships.find(row => row.id === candidate.relationshipId);
    const target = story.jobs.find(row => row.key === 'job:coordinator');
    if (!relationship || !target || target.id === relationship.jobId) return;
    await asPersona(ctx, { story, persona: approver.key, permissions: ['huvela.access.manage'] }, async (as) => {
      const profile = await createProfile(as, { name: 'Proposta salarial de promoção fictícia', capabilities: ['huvela.pay.manage', 'huvela.compensation.read'], dataClasses: ['employment', 'compensation'] });
      await grantAccess(as, { userId: `${PERSONA_USER_PREFIX}${administrator.key}`, profileId: profile.id, legalEntityIds: [relationship.legalEntityId], reason: 'Preparação da proposta de promoção fictícia.' });
    });
    // The administrator is also the candidate's line manager, which selects the nomination lens.
    await asPersona(ctx, { story, persona: administrator.key, permissions: ['huvela.career.configure', 'huvela.career.promotions_manage', 'huvela.career.promotions_nominate', 'huvela.approvals.manage', 'huvela.pay.manage', 'huvela.compensation.read'] }, async (as) => {
      if ((await nominations(as, { relationshipId: relationship.id })).length) return;
      const named = { kind: 'person', personId: approver.personId } as const;
      await publishRouteVariant(as, { requestType: 'career.promotion', key: 'taruvel_demo', name: 'Indicações para promoção', definition: {
        fallback: named, stages: [{ key: 'hr', approvers: [named], quorum: { kind: 'all' } }],
      } });
      await saveConditions(as, { jobId: target.id, enabled: true, conditions: [{ kind: 'human_check', label: 'Conversou sobre as responsabilidades do cargo' }] });
      const draft = await nominate(as, {
        relationshipId: relationship.id, targetJobId: target.id, date: LocalDate.addDays(story.anchor, 21),
        justification: 'Concluiu a preparação para coordenar as rotinas da equipe.',
        payProposal: { amount: '12000.00', payUnit: 'monthly' },
      });
      // Leave the case in HR's queue: the candidate still holds a Position for the current Job.
      // Approval would authorize a job change without a matching target Position.
      await submitNomination(as, { nominationId: draft.id }, { expectedVersion: draft.version });
    });
  },
};
