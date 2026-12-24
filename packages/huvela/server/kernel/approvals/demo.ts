/**
 * The `approvals` kernel module's facts in the shared demo story, through its own entry points and
 * the demo Request Types:
 *
 * - a Route Variant of the expense claim for amounts above 1,000 with a second, HR stage;
 * - cases in every state: an operator's claim waiting for the manager persona; a night operator's
 *   large claim approved by the manager and waiting for the HR generalist persona; one approved,
 *   one rejected, one returned, one withdrawn and one expired; the chief executive's claim, which
 *   has no line manager, with the administrator persona as fallback holder;
 * - for the cases page's bar: an operator's claim opened eight days ago and still waiting past its
 *   due day (overdue), and a forklift operator's housing claim under a Route Variant that shows a
 *   housing request opened before the logistics company had an HR generalist (blocked);
 * - a batch case over two operators of the plant, prepared by the payroll analyst persona, who is
 *   excluded from deciding it, waiting for the HR generalist persona;
 * - a Substitute: the administrator persona stands in for the technology manager during her
 *   absence, so the developer's pending claim shows in the administrator's approvals;
 * - an away period ("While I am away") of the manager persona three weeks ahead, with the
 *   Acting Manager of Maintenance, a peer, deciding every kind of request;
 * - a relocation claim of the developer through a three-stage variant, opened three days ago: her
 *   line manager's stage decided by the administrator persona as Substitute for the technology
 *   manager; a mobility committee of three that needs two, where one has decided and the stage is
 *   overdue (the HR generalist and administrator personas still decide it); and the payroll check
 *   the Brazilian Country Pack requires, still ahead. The variant has three versions for the route
 *   editor: the manager and payroll five weeks ago, the committee added ten days ago (the claim's),
 *   and today the committee moved first with two days; the payroll stage is locked in place in
 *   every one.
 *
 * Read by `server/demo/seeds.ts`; never in the production bundle.
 */
import { type DemoSeed, type DemoStory, at } from '../../demo';
import { PERSONA_USER_PREFIX } from '../access';
import { recordAuditEvent } from '../audit';
import { HuvelaError } from '../errors';
import type { CommandContext } from '../http';
import type { Id } from '../ids';
import { auditSubjectOf, decideStep, openCase } from './cases';
import type { Outcome } from './domain/cases';
import { demoBatchType, demoExpenseType } from './demo-types';
import { closeCase, lockCase } from './engine';
import { expire } from './reactions';
import { approvalCase } from './schema';
import { insertSubstitute } from './substitutes';
import { publishRouteVariant } from './variants';

const relationshipKey = (slug: string) => `relationship:${slug}`;

interface Claim {
  readonly key: string;
  readonly requester: string;
  readonly amount: number;
  readonly category: string;
}

async function claim(ctx: CommandContext, story: DemoStory, input: Claim): Promise<Id> {
  const relationship = story.relationship(relationshipKey(input.requester));
  const subjectId = story.id(`approvals:request:${input.key}`);
  const opened = await openCase(ctx, {
    id: story.id(`approvals:case:${input.key}`),
    requestType: demoExpenseType.key,
    subject: { kind: demoExpenseType.subjectKind, id: subjectId, personId: relationship.personId, relationshipId: relationship.id, legalEntityId: relationship.legalEntityId },
    revision: '1',
    facts: { amount: input.amount, category: input.category },
    requesterPersonId: relationship.personId,
  });
  if (opened.status === 'not_coverable') throw new TypeError(`Demo claim ${input.key} is not coverable`);
  return opened.caseId;
}

/**
 * Decides a case as one of the story's people (a persona decides as their demo Host User). Where the
 * people port does not answer from the cast (a test's empty port), that person is not the approver
 * and the case is left waiting.
 */
async function decideAs(ctx: CommandContext, story: DemoStory, caseId: Id, approver: string, outcome: Outcome, comment: string | null = null): Promise<void> {
  const relationship = story.relationship(relationshipKey(approver));
  const persona = story.personas.find(item => item.relationshipId === relationship.id);
  try {
    await decideStep(ctx, { caseId, outcome, comment }, { userId: persona ? `${PERSONA_USER_PREFIX}${persona.key}` : null, personId: relationship.personId });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'no_access')) throw error;
  }
}

async function withdraw(ctx: CommandContext, caseId: Id): Promise<void> {
  const row = await lockCase(ctx, caseId);
  const closed = await closeCase(ctx, row, 'withdrawn');
  await recordAuditEvent(ctx, {
    action: 'approvals.approval_case.withdrawn',
    subject: auditSubjectOf(closed),
    reason: 'A viagem foi cancelada',
    changes: [{ table: approvalCase, id: row.id, fields: [approvalCase.state] }],
  });
}

/**
 * A batch over two operators of the plant. Where the people port does not answer from the cast (a
 * test's empty port), the members are unknown or nobody covers them, and nothing is opened.
 */
async function batchCase(ctx: CommandContext, story: DemoStory): Promise<void> {
  const members = [story.relationship(relationshipKey('operator')), story.relationship(relationshipKey('operator-night'))];
  try {
    await openCase(ctx, {
      id: story.id('approvals:case:plant-shift-allowance'),
      requestType: demoBatchType.key,
      subject: { kind: demoBatchType.subjectKind, id: story.id('approvals:request:plant-shift-allowance'), legalEntityId: members[0]!.legalEntityId },
      members: members.map(item => item.id),
      revision: '1',
      requesterPersonId: story.persona('payroll_analyst').personId,
      // The payroll analyst prepared the batch: as its preparer she may never decide it, and the
      // trail says persons are excluded.
      excludedPersons: [story.persona('payroll_analyst').personId],
    });
  }
  catch (error) {
    if (!HuvelaError.is(error, 'invalid_input')) throw error;
  }
}

/**
 * The relocation claim of the stage track, its past written under `at`: the variant published ten
 * days ago, the claim opened three days ago, the Substitute's decision two days ago (the
 * committee's stage then falls due the next day) and one committee member's yesterday.
 */
async function relocationCase(ctx: CommandContext, story: DemoStory): Promise<void> {
  const person = (slug: string) => ({ kind: 'person' as const, personId: story.relationship(relationshipKey(slug)).personId });
  const manager = { key: 'manager', label: 'Gestor imediato', approvers: [{ kind: 'line_manager' as const, level: 1 }], quorum: { kind: 'all' as const }, due: { amount: 3, unit: 'business_days' as const } };
  const committee = {
    key: 'committee',
    label: 'Comitê de mobilidade',
    approvers: [person('people-manager'), person('hr-analyst'), person('finance-manager')],
    quorum: { kind: 'n' as const, count: 2 },
    due: { amount: 1, unit: 'calendar_days' as const },
    escalation: { kind: 'line_manager' as const, level: 2 },
  };
  // The stage the Brazilian Country Pack requires: the route editor draws it locked in place.
  const payroll = { key: 'payroll', label: 'Conferência da folha', approvers: [{ kind: 'profile_holders' as const, profile: 'payroll_analyst' }], quorum: { kind: 'any' as const }, requiredBy: 'br' };
  const variant = {
    requestType: demoExpenseType.key,
    name: 'Mudança de cidade: gestor, comitê e folha',
    priority: 5,
    conditions: [{ fact: 'category', operator: 'eq' as const, value: 'relocation' }],
  };
  const fallback = { kind: 'profile_holders' as const, profile: 'administrator' };
  // Version 1, five weeks ago: the manager, then the payroll check.
  await at(ctx, story.date({ days: -35 }), past => publishRouteVariant(past, {
    ...variant,
    key: 'relocation',
    name: 'Mudança de cidade: gestor e folha',
    definition: { stages: [manager, payroll], fallback, expiry: { amount: 30, unit: 'calendar_days' } },
    note: 'Ajuda de mudança conferida pelo gestor e pela folha.',
  }));
  // Version 2, ten days ago: a mobility committee between them; the relocation claim below runs on it.
  await at(ctx, story.date({ days: -10 }), past => publishRouteVariant(past, {
    ...variant,
    variant: 'relocation',
    definition: { stages: [manager, committee, payroll], fallback, expiry: { amount: 45, unit: 'calendar_days' } },
    note: 'Ajuda de mudança: o comitê decide com dois votos e a folha confere o pagamento.',
  }));
  const caseId = await at(ctx, story.date({ days: -3 }), past => claim(past, story, { key: 'developer-relocation', requester: 'developer', amount: 3800, category: 'relocation' }));
  // The administrator persona stands in for the technology manager (the Substitute seeded above).
  await at(ctx, story.date({ days: -2 }), past => decideAs(past, story, caseId, 'people-manager', 'approved', 'Aprovado em nome da gestora de tecnologia, que está ausente.'));
  await at(ctx, story.date({ days: -1 }), past => decideAs(past, story, caseId, 'finance-manager', 'approved', 'Valor dentro da política de mobilidade.'));
  // Version 3, today: the committee first and two days for it, with a reminder. The open claim keeps version 2.
  await publishRouteVariant(ctx, {
    ...variant,
    variant: 'relocation',
    definition: {
      stages: [{ ...committee, due: { amount: 2, unit: 'calendar_days' }, reminders: [1] }, manager, payroll],
      fallback,
      expiry: { amount: 45, unit: 'calendar_days' },
    },
    note: 'O comitê de mobilidade passa a decidir primeiro e ganha dois dias corridos.',
  });
}

export const demo: DemoSeed = {
  dependsOn: ['structure', 'access'],
  async seed(ctx, story) {
    await publishRouteVariant(ctx, {
      requestType: demoExpenseType.key,
      key: 'large-claims',
      name: 'Reembolsos altos: gestor e depois RH',
      priority: 10,
      conditions: [{ fact: 'amount', operator: 'gt', value: 1000 }],
      definition: {
        stages: [
          { key: 'manager', label: 'Gestor imediato', approvers: [{ kind: 'line_manager', level: 1 }], quorum: { kind: 'all' }, due: { amount: 3, unit: 'business_days' } },
          { key: 'hr', label: 'RH da empresa', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' }, due: { amount: 5, unit: 'business_days' } },
        ],
        fallback: { kind: 'profile_holders', profile: 'administrator' },
        expiry: { amount: 45, unit: 'calendar_days' },
      },
      note: 'Reembolsos acima de 1.000 são conferidos pelo RH depois do gestor.',
    });

    await claim(ctx, story, { key: 'operator-boots', requester: 'operator', amount: 180, category: 'safety_equipment' });
    const large = await claim(ctx, story, { key: 'night-operator-course', requester: 'operator-night', amount: 2400, category: 'training' });
    await decideAs(ctx, story, large, 'production-coordinator', 'approved', 'Curso combinado no plano anual.');

    const approved = await claim(ctx, story, { key: 'developer-conference', requester: 'developer', amount: 650, category: 'travel' });
    await decideAs(ctx, story, approved, 'technology-manager', 'approved');
    const rejected = await claim(ctx, story, { key: 'sales-dinner', requester: 'sales-representative-2', amount: 420, category: 'meals' });
    await decideAs(ctx, story, rejected, 'sales-manager', 'rejected', 'Jantares com clientes saem do orçamento comercial.');
    const returned = await claim(ctx, story, { key: 'accountant-books', requester: 'accountant', amount: 230, category: 'books' });
    await decideAs(ctx, story, returned, 'finance-manager', 'returned', 'Anexe os comprovantes, por favor.');
    await withdraw(ctx, await claim(ctx, story, { key: 'assistant-taxi', requester: 'finance-assistant', amount: 60, category: 'travel' }));
    const stale = await claim(ctx, story, { key: 'designer-software', requester: 'developer-social-name', amount: 300, category: 'software' });
    await expire(ctx, { caseId: stale, round: 1 });
    await claim(ctx, story, { key: 'ceo-travel', requester: 'ceo', amount: 900, category: 'travel' });

    const technology = story.relationship(relationshipKey('technology-manager'));
    await insertSubstitute(ctx, {
      id: story.id('approvals:substitute:technology-manager'),
      approverPersonId: technology.personId,
      substitutePersonId: story.persona('administrator').personId,
      from: story.date({ days: -3 }),
      to: story.date({ days: 10 }),
      requestTypes: [demoExpenseType.key],
      reason: 'A gestora de tecnologia está ausente; a operação de pessoas cobre as aprovações dela.',
    });
    // An away period is a Substitute for every Request Type (`requestTypes: null`). The demo writes
    // it directly: `insertAway` checks names through `people`, whose seed runs after this one.
    await insertSubstitute(ctx, {
      id: story.id('approvals:away:production-coordinator'),
      approverPersonId: story.persona('manager').personId,
      substitutePersonId: story.relationship(relationshipKey('maintenance-technician-acting')).personId,
      from: story.date({ days: 21 }),
      to: story.date({ days: 35 }),
      requestTypes: null,
      reason: 'Férias programadas.',
    });
    await claim(ctx, story, { key: 'developer-laptop-bag', requester: 'developer-moving-to-manaus', amount: 120, category: 'equipment' });
    await relocationCase(ctx, story);

    // Overdue: opened eight days ago, its three business days long gone.
    await at(ctx, story.date({ days: -8 }), past => claim(past, story, { key: 'operator-gloves', requester: 'operator-2', amount: 95, category: 'safety_equipment' }));
    // Open the housing request before the first logistics HR Grant, when neither seat could resolve.
    await at(ctx, story.date({ days: -401 }), async (past) => {
      await publishRouteVariant(past, {
        requestType: demoExpenseType.key,
        key: 'housing',
        name: 'Auxílio-moradia: RH da empresa',
        priority: 20,
        conditions: [{ fact: 'category', operator: 'eq', value: 'housing' }],
        definition: {
          stages: [{ key: 'hr', label: 'RH da empresa', approvers: [{ kind: 'profile_holders', profile: 'hr_generalist' }], quorum: { kind: 'any' } }],
          fallback: { kind: 'profile_holders', profile: 'hr_generalist' },
        },
        note: 'O auxílio-moradia é conferido pelo RH da empresa de quem o pede.',
      });
      await claim(past, story, { key: 'forklift-housing', requester: 'forklift-operator', amount: 780, category: 'housing' });
    });

    await batchCase(ctx, story);
  },
};
