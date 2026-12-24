/**
 * Operation group `relationships/external`'s share of the `people` area's demo. The relationship
 * core's part runs both steps, so that they come before the parts that add rules a confirmation
 * checks (document requirements), as every other story hire does:
 *
 * - `seedExternalParties`, before the core part's hires: the story's four External Parties (a
 *   school, a staffing agency, a training entity and a contractor's own company, all fictional),
 *   so that the intern's school and the apprentice's training entity already exist;
 * - `seedEngagements`, after them: the developer engaged through their own company (coordinated
 *   by the technology manager) with an open Classification Review, and the three workers of one
 *   agency at the Manaus plant, coordinated by the plant assistant. Drafted and confirmed through
 *   the core group's write path, so every guardrail applies: no Registration Number, no Reporting
 *   Line, an External Party and a Contract Coordinator.
 *
 * The group's own part (`demo`) stays `null`.
 *
 * Text a customer would have typed (service descriptions, the review's notes) is in Brazilian
 * Portuguese. Ids come from story keys.
 */
import type { DemoRelationship, DemoStory } from '../../../../demo';
import type { CommandContext } from '../../../../kernel/http';
import { confirmDraft, insertDraft } from '../core/relationships';
import { findRelationship } from '../core/rows';
import { placementFactsOf } from '../placement/demo';
import { ASSIGNMENT_GROUP, COST_ALLOCATION_GROUP, REPORTING_LINE_GROUP } from '../placement/fact-groups';
import { isNonEmployeeKind } from './domain/guardrails';
import type { ExternalPartyRole } from './domain/parties';
import { insertParty } from './parties';
import { insertReview } from './reviews';

/** The role of each kind of party the story names. */
const ROLES: Readonly<Record<DemoStory['externalParties'][number]['kind'], ExternalPartyRole>> = {
  school: 'school',
  staffing_agency: 'agency',
  training_entity: 'training_entity',
  contractor_company: 'contractor_company',
};

/** What each non-employee relationship of the story does, as HR would describe it. */
const SERVICES: Readonly<Record<string, string>> = {
  'relationship:contractor-developer': 'Desenvolvimento e manutenção do aplicativo de pedidos, por entregas mensais acordadas.',
  'relationship:external-security': 'Vigilância patrimonial noturna da planta de Manaus, prestada pela Quelinto.',
  'relationship:external-cleaning': 'Limpeza e conservação das áreas administrativas da planta de Manaus.',
  'relationship:external-cleaning-2': 'Limpeza e conservação das áreas de produção da planta de Manaus.',
};

/** The answers the open review already has, with the reviewer's notes. */
const REVIEW_ANSWERS = {
  cannot_be_substituted: { answer: 'no', note: 'O contrato com a Neves Codavel permite indicar outro desenvolvedor da empresa.' },
  works_continuously: { answer: 'yes', note: 'Atua no projeto há mais de um ano, com entregas todo mês.' },
  fixed_monthly_pay: { answer: 'no', note: 'Faturamento por entrega, com nota fiscal da empresa.' },
  takes_orders_on_how_and_when: { answer: 'unknown', note: 'Verificar com a coordenação como as prioridades são definidas.' },
  reports_to_a_manager: { answer: 'no', note: null },
} as const;

/** The story's External Parties, saved once; the core part calls it before its hires. */
export async function seedExternalParties(ctx: CommandContext, story: DemoStory): Promise<void> {
  for (const party of story.externalParties) {
    await insertParty(ctx, {
      id: party.id,
      type: 'organization',
      name: party.name,
      country: party.country,
      taxIdKind: party.taxId.scheme,
      taxId: party.taxId.value,
      roles: [ROLES[party.kind]],
    });
  }
}

/**
 * The story's placement of a non-employee relationship, without a Reporting Line; an external
 * worker, who holds no Job in the story, has no Assignment either, and its Cost Allocation is the
 * story's, sent as shares.
 */
function placementOf(story: DemoStory, relationship: DemoRelationship): Record<string, unknown> {
  const left: readonly string[] = relationship.jobId === null ? [REPORTING_LINE_GROUP, ASSIGNMENT_GROUP] : [REPORTING_LINE_GROUP];
  const facts = Object.fromEntries(Object.entries(placementFactsOf(story, relationship)).filter(([code]) => !left.includes(code)));
  if (relationship.jobId !== null) return facts;
  return { ...facts, [COST_ALLOCATION_GROUP]: { shares: relationship.costAllocation.map(share => ({ costCentreId: share.costCentreId, share: share.share })) } };
}

async function seedRelationship(ctx: CommandContext, story: DemoStory, relationship: DemoRelationship): Promise<void> {
  await insertDraft(ctx, {
    id: relationship.id,
    movementId: story.id(`relationships-external:engagement:${relationship.key}`),
    personId: relationship.personId,
    legalEntityId: relationship.legalEntityId,
    kind: relationship.kind,
    start: relationship.start,
    contractTerms: {
      contractType: 'indefinite',
      externalPartyId: relationship.externalPartyId,
      coordinatorRelationshipId: relationship.contractCoordinatorId,
      serviceDescription: SERVICES[relationship.key] ?? null,
    },
    facts: placementOf(story, relationship),
    workEmail: relationship.workEmail,
  });
  await confirmDraft(ctx, await findRelationship(ctx, relationship.id), {});
}

/** The story's contractor and external workers, after the core part's hires. */
export async function seedEngagements(ctx: CommandContext, story: DemoStory): Promise<void> {
  for (const relationship of story.relationships) {
    if (!isNonEmployeeKind(relationship.kind)) continue;
    await seedRelationship(ctx, story, relationship);
  }
  const reviewed = story.relationships.find(item => item.key === story.cases.contractorWithClassificationReview);
  if (reviewed) {
    await insertReview(ctx, await findRelationship(ctx, reviewed.id), {
      id: story.id('relationships-external:review:contractor-developer'),
      relationshipId: reviewed.id,
      answers: REVIEW_ANSWERS,
    });
  }
}

export const demo = null;
