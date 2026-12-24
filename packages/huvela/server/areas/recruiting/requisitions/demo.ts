/**
 * Operation group `requisitions`'s part of the `recruiting` area's demo (items 2 to 9), written
 * through the group's own write paths and decided in the Inbox by the administrator persona, whom
 * the default route's fallback names while nobody holds the recruiting lead profile:
 *
 * - awaiting approval: a second maintenance technician for the Manaus plant, replacing one, asked
 *   for by the acting maintenance manager;
 * - returned for amendment: a marketing analyst in São Paulo;
 * - authorised: the standing requisition for ten production operators in Manaus, valid for ten more
 *   days; a quality analyst for the unit whose headship is vacant; a sales representative in
 *   Lisbon, in euros; a shift leader for an internal Opening; and the confidential replacement of
 *   the finance manager.
 *
 * Where a persona is not in force (a test that loads a few seeds) the requisitions stay pending.
 */
import { type DemoStory, asPersona } from '../../../demo';
import { decideCase } from '../../../kernel/approvals';
import type { CommandContext } from '../../../kernel/http';
import { type RequisitionRow, type RequisitionTermsInput, findRequisition, writeDraft, writeSubmission } from './requisitions';

/** The ids the openings part opens its Openings from. */
export const DEMO_REQUISITIONS = {
  maintenance: 'recruiting:requisition-maintenance',
  marketing: 'recruiting:requisition-marketing',
  operators: 'recruiting:requisition-operators',
  quality: 'recruiting:requisition-quality',
  lisbon: 'recruiting:requisition-lisbon',
  shiftLeader: 'recruiting:requisition-shift-leader',
  finance: 'recruiting:requisition-finance',
  people: 'recruiting:requisition-people',
} as const;

type Outcome = 'pending' | 'returned' | 'approved';

interface DemoRequisition {
  readonly key: string;
  readonly requester: string;
  readonly outcome: Outcome;
  readonly terms: (story: DemoStory) => RequisitionTermsInput;
}

const relationship = (story: DemoStory, slug: string) => story.relationship(`relationship:${slug}`);

const INDUSTRIA = 'legal-entity:taruvel-industria';

const REQUISITIONS: readonly DemoRequisition[] = [
  {
    key: DEMO_REQUISITIONS.people,
    requester: 'people-manager',
    outcome: 'approved',
    terms: story => ({
      title: 'Analista de Pessoas — integração',
      justification: 'Ampliar o acompanhamento das novas turmas durante o primeiro mês.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:sao-paulo').id,
      unitId: story.unit('unit:people').id,
      jobId: story.job('job:hr-analyst').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:administration'),
      slots: 1,
    }),
  },
  {
    key: DEMO_REQUISITIONS.maintenance,
    requester: 'maintenance-technician-acting',
    outcome: 'pending',
    terms: story => ({
      title: 'Técnico(a) de manutenção — reposição',
      justification: 'Reposição do técnico que se aposenta no próximo trimestre; a linha de envase não pode ficar com um só técnico por turno.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:manaus').id,
      unitId: story.unit('unit:maintenance').id,
      jobId: story.job('job:maintenance-technician').id,
      kind: 'replacement',
      costCentreId: story.id('cost-centre:maintenance'),
      slots: 1,
      budgetMin: '3200.00',
      budgetMax: '4200.00',
      currency: 'BRL',
      payPeriod: 'month',
      replacesRelationshipIds: [relationship(story, 'maintenance-technician-2').id],
    }),
  },
  {
    key: DEMO_REQUISITIONS.marketing,
    requester: 'marketing-coordinator',
    outcome: 'returned',
    terms: story => ({
      title: 'Analista de marketing',
      justification: 'Apoio às campanhas do segundo semestre.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:sao-paulo').id,
      unitId: story.unit('unit:marketing').id,
      jobId: story.job('job:marketing-analyst').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:commercial'),
      slots: 1,
      budgetMax: '6500.00',
      currency: 'BRL',
      payPeriod: 'month',
    }),
  },
  {
    key: DEMO_REQUISITIONS.operators,
    requester: 'production-coordinator',
    outcome: 'approved',
    terms: story => ({
      title: 'Operadores(as) de produção — banco permanente',
      justification: 'Requisição permanente para repor e ampliar o quadro da produção ao longo do ano.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:manaus').id,
      unitId: story.unit('unit:production').id,
      jobId: story.job('job:production-operator').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:manaus-production'),
      slots: 10,
      budgetMin: '1900.00',
      budgetMax: '2300.00',
      currency: 'BRL',
      payPeriod: 'month',
      standing: true,
      validUntil: story.date({ days: 10 }),
    }),
  },
  {
    key: DEMO_REQUISITIONS.quality,
    requester: 'plant-manager',
    outcome: 'approved',
    terms: story => ({
      title: 'Analista de qualidade',
      justification: 'A qualidade está sem coordenação e com um analista a menos desde a auditoria do cliente.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:manaus').id,
      unitId: story.unit('unit:quality').id,
      jobId: story.job('job:quality-analyst').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:manaus-production'),
      slots: 1,
      budgetMin: '4800.00',
      budgetMax: '6200.00',
      currency: 'BRL',
      payPeriod: 'month',
    }),
  },
  {
    key: DEMO_REQUISITIONS.lisbon,
    requester: 'europe-manager',
    outcome: 'approved',
    terms: story => ({
      title: 'Representante comercial — Lisboa',
      justification: 'Cobertura da carteira de clientes do norte de Portugal.',
      legalEntityId: story.legalEntity('legal-entity:taruvel-europa').id,
      establishmentId: story.establishment('establishment:lisboa').id,
      unitId: story.unit('unit:europe-sales').id,
      jobId: story.job('job:sales-representative').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:lisboa'),
      slots: 1,
      budgetMin: '1800.00',
      budgetMax: '2400.00',
      currency: 'EUR',
      payPeriod: 'month',
    }),
  },
  {
    key: DEMO_REQUISITIONS.shiftLeader,
    requester: 'production-coordinator',
    outcome: 'approved',
    terms: story => ({
      title: 'Líder de turno — recrutamento interno',
      justification: 'Abertura do terceiro turno; preferência por quem já opera a linha.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:manaus').id,
      unitId: story.unit('unit:production').id,
      jobId: story.job('job:shift-leader').id,
      kind: 'new',
      costCentreId: story.id('cost-centre:manaus-production'),
      slots: 1,
    }),
  },
  {
    key: DEMO_REQUISITIONS.finance,
    requester: 'corporate-director',
    outcome: 'approved',
    terms: story => ({
      title: 'Gerente financeiro(a)',
      justification: 'Sucessão da gerência financeira, tratada com sigilo até a comunicação.',
      legalEntityId: story.legalEntity(INDUSTRIA).id,
      establishmentId: story.establishment('establishment:sao-paulo').id,
      unitId: story.unit('unit:finance').id,
      jobId: story.job('job:manager').id,
      kind: 'replacement',
      costCentreId: story.id('cost-centre:administration'),
      slots: 1,
      replacesRelationshipIds: [relationship(story, 'finance-manager').id],
    }),
  },
];

/** The administrator persona decides the requisition's case in the Inbox. */
async function decide(ctx: CommandContext, story: DemoStory, row: RequisitionRow, outcome: Exclude<Outcome, 'pending'>): Promise<void> {
  if (!row.approvalCaseId) return;
  const caseId = row.approvalCaseId;
  await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.self.use'] }, async (as) => {
    await decideCase(as, {
      caseId,
      outcome,
      comment: outcome === 'returned' ? 'Detalhar a justificativa e a faixa salarial antes de aprovar.' : 'De acordo.',
      statement: 'Decisão registrada como autoridade única da demonstração.',
    });
  });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    for (const item of REQUISITIONS) {
      const id = story.id(item.key);
      if (await findRequisition(ctx, id).catch(() => null)) continue;
      const requester = relationship(story, item.requester);
      const draft = await writeDraft(ctx, { ...item.terms(story), newId: id, requesterPersonId: requester.personId, hiringManagerPersonId: requester.personId }, null);
      const submitted = await writeSubmission(ctx, draft);
      if (item.outcome !== 'pending') await decide(ctx, story, submitted, item.outcome);
    }
  },
};
