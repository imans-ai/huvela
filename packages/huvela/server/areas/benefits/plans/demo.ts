/**
 * Operation group `plans`'s part of the `benefits` area's demo: `null`, or `{ seed(ctx, story) }`
 * adding this group's facts through entry points, with ids derived from story keys. The area's
 * `demo.ts` runs the parts in a fixed order and declares their dependencies.
 */
import { type DemoSeed, type DemoStory, asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, grantAccess, listProfiles } from '../../../kernel/access';
import { type CommandContext, defineCommand } from '../../../kernel/http';
import { deterministicId } from '../../../kernel/ids';
import { addClause, approveClauseVersion, registerAgreement } from '../../../kernel/rules';
import { LocalDate } from '../../../kernel/time';
import { createExternalParty } from '../../people';
import { requestChange, requestEnrolment } from '../enrolments/enrolments';
import { onTermination } from '../continuation/continuation';
import { reconcileProviderInvoice } from '../providers/invoices';
import { prepareProviderFile } from '../providers/providers';
import { BENEFITS_ANALYST_PROFILE, MANAGE } from '../shared';
import { publishPlanVersion, savePlan } from './plans';

const replayTermination = defineCommand('benefits.replayDemoTermination', onTermination);

/** The previous meal allowance has lapsed, and HR has not recorded a renewal decision yet. */
async function seedMealClause(ctx: CommandContext, story: DemoStory): Promise<void> {
  const entity = story.legalEntity('legal-entity:taruvel-industria');
  const agreement = await registerAgreement(ctx, {
    title: 'ACT Taruvel Indústria — Auxílio-refeição em São Paulo',
    instrument: 'act', registration: 'MR990163/DEMO',
    validFrom: story.date({ months: -12 }), validTo: story.date({ days: -15 }),
    parties: [
      { role: 'worker_union', name: 'Sindicato dos Empregados Administrativos nas Indústrias do Vale do Corimbé' },
      { role: 'employer', name: entity.legalName },
    ],
    scope: [{ legalEntityId: entity.id, establishmentId: story.establishment('establishment:sao-paulo').id }],
  });
  const detail = await addClause(ctx, {
    agreementId: agreement.id, number: 'Cláusula 4ª', title: 'Auxílio-refeição por dia trabalhado',
    parameterKey: 'benefits.meal_daily_value', value: { amount: '32', currency: 'BRL', unit: 'per_day' },
    text: 'Crédito de R$ 32,00 no cartão refeição por dia trabalhado durante a vigência do acordo.',
  });
  await approveClauseVersion(ctx, { versionId: detail.clauses[0]!.draft!.id });
}

export const demo: Omit<DemoSeed, 'dependsOn'> = {
  async seed(ctx, story) {
    const entity = story.legalEntities[0];
    if (!entity) return;
    const life = await savePlan(ctx, { name: 'Seguro de vida coletivo', kind: 'life_insurance', delivery: 'provider' });
    const providerId = deterministicId('benefits-demo-provider', entity.id);
    await createExternalParty(ctx, { id: providerId, type: 'organization', name: 'Vivera Benefícios', country: 'BR', roles: ['provider'] });
    const month = LocalDate.startOfMonth(story.anchor);
    await publishPlanVersion(ctx, {
      planId: life.id, legalEntityId: entity.id, providerId, from: LocalDate.addMonths(month, -1), source: 'policy', mode: 'automatic', currency: 'BRL', counting: 'fixed_monthly',
      options: [{ code: 'standard', name: 'Cobertura padrão', employer: '16.00', employee: '0' }],
    });
    const administrator = story.persona('administrator');
    const [worker, coveredWorker] = story.relationships.filter(row => row.legalEntityId === entity.id && row.kind === 'employee'
      && !row.draft && row.personId !== administrator.personId && row.start <= LocalDate.addMonths(month, -1) && !row.end);
    if (worker) {
      await asPersona(ctx, { story, persona: 'administrator', permissions: [MANAGE, 'huvela.payroll_financial.read'] }, async (as) => {
        const profile = (await listProfiles(ctx, {})).find(row => row.key === BENEFITS_ANALYST_PROFILE);
        if (!profile) throw new Error('The Benefits demo requires the Benefits Analyst reference profile');
        await grantAccess(ctx, {
          userId: `${PERSONA_USER_PREFIX}administrator`, profileId: profile.id, legalEntityIds: [entity.id],
          from: LocalDate.addMonths(month, -1), reason: 'Administração de benefícios da empresa industrial',
        });
        const enrolment = await requestEnrolment(as, { relationshipId: worker.id, planId: life.id,
          date: LocalDate.addMonths(month, -1), option: 'standard', channel: 'automatic' });
        await requestChange(as, { enrolmentId: enrolment.id, kind: 'end', date: month, reason: 'Encerramento da cobertura anterior' }, { expectedVersion: enrolment.version });
        await prepareProviderFile(as, { providerId, cutoff: month, enrolmentIds: [enrolment.id] });
        await reconcileProviderInvoice(as, { providerId, legalEntityId: entity.id, from: month, reference: 'TARUVEL-DEMO',
          lines: [{ beneficiaryReference: enrolment.id, option: 'standard', amount: '16.00', currency: 'BRL' }] });
        // One current, valued entitlement for the analytics fixture, separately from the disputed invoice.
        if (coveredWorker) await requestEnrolment(as, { relationshipId: coveredWorker.id, planId: life.id,
          date: month, option: 'standard', channel: 'automatic' });
      });
    }
    const terminated = story.relationship(story.cases.terminated);
    const pastCoverage = terminated.legalEntityId === entity.id ? terminated.end : null;
    const health = await savePlan(ctx, { name: 'Assistência médica Taruvel', kind: 'health', delivery: 'provider', regulatoryProfile: 'health_continuation' });
    await publishPlanVersion(ctx, {
      planId: health.id, legalEntityId: entity.id, providerId, from: pastCoverage ? LocalDate.addMonths(pastCoverage, -1) : story.anchor,
      source: 'policy', mode: 'self_service', currency: 'BRL', counting: 'fixed_monthly',
      options: [
        { code: 'standard', name: 'Cobertura regional', employer: '220.00', employee: '0' },
        { code: 'extended', name: 'Cobertura ampliada', employer: '310.00', employee: '0', requiresApproval: true },
        { code: 'national', name: 'Cobertura nacional', employer: '310.00', employee: '45.00' },
      ],
    });
    if (worker && pastCoverage) {
      await asPersona(ctx, { story, persona: 'administrator', permissions: [MANAGE, 'huvela.payroll_financial.read'] }, async (as) => {
        await requestEnrolment(as, { relationshipId: terminated.id, planId: health.id,
          date: LocalDate.addMonths(pastCoverage, -1), option: 'standard', channel: 'hr' });
        // Benefits loads after People; replay the story's applied termination now the enrolment exists.
        await replayTermination(as, { movementId: story.id(`relationships-chains:termination:${terminated.key}`), relationshipId: terminated.id,
          personId: terminated.personId, legalEntityId: terminated.legalEntityId, endedOn: LocalDate.addDays(pastCoverage, 1) });
      });
    }
    const transport = await savePlan(ctx, { name: 'Vale-transporte Taruvel', kind: 'transport', delivery: 'card', regulatoryProfile: 'transport_voucher' });
    await publishPlanVersion(ctx, {
      planId: transport.id, legalEntityId: entity.id, from: story.anchor, source: 'law', mode: 'offer_required', currency: 'BRL', counting: 'planned_presential_days',
      options: [{ code: 'standard', name: 'Vale-transporte', employer: '0', employee: '0' }], exclusions: ['holiday'],
    });
    const meal = await savePlan(ctx, { name: 'Cartão refeição Taruvel', kind: 'meal', delivery: 'card' });
    await seedMealClause(ctx, story);
    await publishPlanVersion(ctx, {
      planId: meal.id, legalEntityId: entity.id, from: story.anchor, source: 'collective_clause', mode: 'automatic', currency: 'BRL', counting: 'planned_working_days',
      options: [{ code: 'standard', name: 'Refeição', employer: '0', employee: '0', parameter: 'meal_daily_value' }], exclusions: ['holiday'],
    });
    const childcare = await savePlan(ctx, { name: 'Reembolso-creche Taruvel', kind: 'childcare', delivery: 'reimbursement', regulatoryProfile: 'childcare_reimbursement' });
    await publishPlanVersion(ctx, {
      planId: childcare.id, legalEntityId: entity.id, from: story.anchor, source: 'policy', mode: 'hr_only', currency: 'BRL', counting: 'manual',
      predicateGroups: [[{ kind: 'relationship_kind', values: ['employee'] }, { kind: 'tenure', values: ['months_3_to_12', 'years_1_to_3', 'years_3_to_5', 'over_5_years'] }]],
      options: [{ code: 'standard', name: 'Reembolso mediante comprovante', employer: '0', employee: '0', parameter: 'childcare_cap' }],
    });
    await savePlan(ctx, { name: 'Auxílio educação Taruvel', kind: 'education', delivery: 'reimbursement' });
  },
};
