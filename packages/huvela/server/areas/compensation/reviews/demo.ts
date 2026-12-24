/**
 * Operation group `reviews`'s part of the `compensation` area's demo: one
 * annual merit review of the Manaus plant's production unit, released, with letters and two stale
 * rows resolved, all through the group's entry point and the story's personas:
 *
 * - "Mérito anual", in the main entity, for employees of Production hired at least three months
 *   ago (the trial hire shows as hired after the cut-off), one budget unit planned by the production
 *   coordinator (the manager persona); her own row is planned by compensation, never by her;
 * - a one-cell guideline (2% to 5%, target 3.5%) that asks a justification outside it; one operator
 *   proposed at 6% with a justification; one row left without a change;
 * - the sheet submitted, calibration, the Decision Package approved by the HR generalist persona,
 *   two outcomes marked communicated by the coordinator (so they land), the rest released by
 *   compensation;
 * - before the release two operators got an Off-cycle Pay Change, so their rows went stale: one is
 *   kept at the approved pay, the other excluded with a reason.
 *
 * The specialist's steps (set-up, launch, calibration, the package, the off-cycle changes, the
 * release) run as the administrator persona, whose profile covers every Legal Entity with the
 * review's codes: the loading user holds no Grant on an empty Organization. Skipped without failing
 * the load where the story does not hold what it needs (the people area, pay, the personas).
 */
import type { DemoStory } from '../../../demo';
import { asPersona } from '../../../demo';
import { PERSONA_USER_PREFIX, endGrant, grantAccess, linkedUserOf, listProfiles } from '../../../kernel/access';
import { caseState, decideCase, reassignStep } from '../../../kernel/approvals';
import { HuvelaError } from '../../../kernel/errors';
import type { CommandContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { proposeOffCycleChange, submitOffCycleChange } from '../structures';
import { resolveNewPay } from './domain/guidance';
import { markCommunicated, release, resolveStaleRow } from './landing';
import { LAUNCH, MANAGE, PLAN, RELEASE, REQUEST } from './kinds';
import { submitPackage } from './packages';
import { calibrate, propose, startCalibration, submitSheet } from './planning';
import { getReview, reviewRows, worksheet } from './reads';
import { convertReviewRequest, fileReviewRequest } from './requests';
import { launchReview, saveReview } from './setup';

const PLANNER_PERMISSIONS = [PLAN, 'huvela.compensation.read', 'huvela.compensation_planning.read'] as const;
/** The Host Permissions the administrator persona acts with as the compensation specialist. */
const SPECIALIST_PERMISSIONS = [
  MANAGE, LAUNCH, RELEASE, PLAN, 'huvela.compensation.view', 'huvela.compensation.read', 'huvela.compensation_planning.read', 'huvela.approvals.decide',
] as const;

/** The merit proposed for each row, in name order: one above the guideline (with a justification), one left out. */
const MERIT = ['3.5', '3', '4', '2.5', '3.5', '6', '3', '4.5', '3', '2', '3.5', '4'] as const;
const OUTSIDE = 'Assumiu a liderança do turno da noite e treinou os quatro operadores admitidos no ano.';

async function seedRequests(ctx: CommandContext, as: CommandContext, story: DemoStory): Promise<void> {
  await fileReviewRequest(as, {
    newId: story.id('compensation:request:people-payroll'),
    relationshipId: story.relationship('relationship:people-payroll-coordinator').id,
    reasonCode: 'merit',
    justification: 'Coordenou a transição da folha e treinou a equipe no novo processo de conferência.',
    desiredDate: story.date({ months: 1 }),
  });
  const decided = await asPersona(ctx, { story, persona: 'manager', permissions: [REQUEST] }, planner => fileReviewRequest(planner, {
    newId: story.id('compensation:request:operator'),
    relationshipId: story.relationship('relationship:operator').id,
    reasonCode: 'adjustment',
    justification: 'Passou a orientar os operadores recém-admitidos na linha de produção.',
    desiredDate: story.date({ months: 1 }),
  }));
  if (decided) await convertReviewRequest(as, {
    requestId: decided.id, decision: 'decline', note: 'A atribuição já foi considerada no ciclo de mérito da produção.',
  }, { expectedVersion: 1 });
}

/** The launcher cannot plan in the same review. Adriana opens this cycle with a scoped, temporary Grant. */
async function seedPeopleReview(ctx: CommandContext, story: DemoStory): Promise<void> {
  const administrator = story.persona('administrator');
  const launcher = story.persona('manager');
  if (!(await linkedUserOf(ctx, administrator.personId)) || !(await linkedUserOf(ctx, launcher.personId))) return;
  const legalEntityId = story.legalEntity('legal-entity:taruvel-industria').id;
  const unitId = story.unit('unit:people').id;
  const profile = (await listProfiles(ctx, {})).find(item => item.key === 'compensation.compensation_specialist');
  if (!profile) throw new Error('The People merit demo requires the Compensation Specialist reference profile');
  const grant = await grantAccess(ctx, {
    userId: `${PERSONA_USER_PREFIX}manager`, profileId: profile.id, legalEntityIds: [legalEntityId],
    from: story.date({ days: -1 }), reason: 'Preparação e abertura do ciclo de mérito da equipe de Pessoas.',
  });
  await asPersona(ctx, { story, persona: 'manager', permissions: [...SPECIALIST_PERMISSIONS] }, async (as) => {
    const draft = await saveReview(as, {
      newId: story.id('compensation:review:people'),
      name: 'Mérito anual — Pessoas São Paulo',
      periodFrom: story.date({ years: -1 }),
      periodTo: story.date({ days: -1 }),
      effectiveDate: story.date({ months: 2 }),
      releaseDate: story.date({ months: 1 }),
      legalEntityIds: [legalEntityId],
      components: ['merit'],
      eligibility: { kinds: ['employee'], unitIds: [unitId], hiredOnOrBefore: story.date({ months: -3 }) },
      matrix: { mode: 'justify', bands: [], positionBreaks: [], cells: [{ band: '*', column: 0, min: '2', target: '3.5', max: '5' }] },
      signalSource: 'none',
      funding: { method: 'sum_of_guideline_targets', percent: null, amounts: [] },
      settings: { overBudget: 'require_exception_stage' },
      budgetUnits: [{ id: story.id('compensation:review:people:unit'), parentId: null, name: 'Pessoas', unitId, plannerPersonId: administrator.personId }],
    });
    await launchReview(as, { id: draft.id }, { expectedVersion: draft.version });
  });
  await endGrant(ctx, { id: grant.id, reason: 'Ciclo de mérito aberto; encerrado o acesso temporário de preparação.' }, { expectedVersion: grant.version });
}

function skippable(error: unknown): boolean {
  return error instanceof HuvelaError && ['no_access', 'no_permission', 'domain_rule_violated', 'not_found', 'unsupported', 'invalid_input'].includes(error.code);
}

/**
 * Decides an Approval Case until it closes. The story holds no compensation specialist, so a stage
 * of the specialists is blocked: the administrator persona hands it to the HR generalist persona,
 * who decides it (the administrator submitted the package and may not decide it).
 */
async function approve(ctx: CommandContext, story: DemoStory, caseId: Id): Promise<void> {
  const decider = story.persona('hr_generalist');
  for (let round = 0; round < 6; round += 1) {
    const state = await caseState(ctx, { caseId });
    if (!state || state.state !== 'pending') return;
    const acted = state.blocked
      ? await asPersona(ctx, { story, persona: 'administrator', permissions: ['huvela.approvals.manage'] }, async (as) => {
          await reassignStep(as, { caseId, personId: decider.personId, reason: 'Sem especialista de remuneração designado; a generalista de RH decide.' }, { expectedVersion: state.version });
          return true;
        })
      : await asPersona(ctx, { story, persona: 'hr_generalist', permissions: ['huvela.approvals.decide'] }, async (as) => {
          await decideCase(as, { caseId, outcome: 'approved', comment: 'De acordo com a diretriz do ciclo.' }, { expectedVersion: state.version });
          return true;
        });
    if (!acted) return;
  }
}

/** The story, with `ctx` the load's context (for the other personas) and `as` the specialist's. */
async function seed(ctx: CommandContext, as: CommandContext, story: DemoStory): Promise<void> {
  const industria = story.legalEntity('legal-entity:taruvel-industria').id;
  const production = story.unit('unit:production').id;
  const coordinator = story.persona('manager');
  const reviewId = story.id('compensation:review:merit');
  const unitId = story.id('compensation:review:merit:production');
  const draft = await saveReview(as, {
    newId: reviewId,
    name: 'Mérito anual — Produção Manaus',
    periodFrom: story.date({ years: -1 }),
    periodTo: story.date({ days: -1 }),
    effectiveDate: story.date({ months: 1 }),
    releaseDate: story.date({ days: 0 }),
    legalEntityIds: [industria],
    components: ['merit', 'adjustment'],
    eligibility: { kinds: ['employee'], unitIds: [production], hiredOnOrBefore: story.date({ months: -3 }) },
    matrix: { mode: 'justify', bands: [], positionBreaks: [], cells: [{ band: '*', column: 0, min: '2', target: '3.5', max: '5' }] },
    signalSource: 'none',
    funding: { method: 'sum_of_guideline_targets', percent: null, amounts: [] },
    settings: { overBudget: 'require_exception_stage' },
    budgetUnits: [{ id: unitId, parentId: null, name: 'Produção', unitId: production, plannerPersonId: coordinator.personId }],
  });
  await launchReview(as, { id: draft.id }, { expectedVersion: draft.version });

  const planned = await asPersona(ctx, { story, persona: 'manager', permissions: [...PLANNER_PERMISSIONS] }, async (planner) => {
    const sheet = await worksheet(planner, { reviewId });
    const rows = sheet.rows.filter(row => !row.plannedByCompensation);
    for (const [index, row] of rows.entries()) {
      const merit = MERIT[index % MERIT.length]!;
      if (index === rows.length - 1) continue;
      try {
        const absolute = index === 0 && row.baseline?.amount ? resolveNewPay(row.baseline.amount, { merit }) : null;
        await propose(planner, { participantId: row.id, components: absolute === null ? { merit } : {}, absoluteAmount: absolute, justification: merit === '6' ? OUTSIDE : null }, { expectedVersion: row.version });
      }
      catch (error) {
        if (!skippable(error)) throw error;
      }
    }
    const own = sheet.budgetUnits.find(unit => unit.id === unitId)?.sheet;
    if (own) await submitSheet(planner, { sheetId: own.id }, { expectedVersion: own.version });
    return true;
  });
  if (!planned) return;

  const detail = await getReview(as, { id: reviewId });
  await startCalibration(as, { id: reviewId }, { expectedVersion: detail.version });
  for (const row of await reviewRows(as, { id: reviewId })) {
    if (row.plannedByCompensation) await calibrate(as, { participantId: row.id, components: { merit: '3' } }, { expectedVersion: row.version });
  }
  const submitted = await submitPackage(as, { reviewId, legalEntityId: industria });
  for (const item of submitted.packages) if (item.approvalCaseId) await approve(ctx, story, item.approvalCaseId);

  const ready = (await reviewRows(as, { id: reviewId })).filter(row => row.landing === 'ready');
  if (ready.length < 4) return;
  // Two operators' pay changes off the cycle before the release: their rows go stale. The kept one
  // is 1%, below every merit proposed, so the approved pay still lies above it.
  const [stayStale, leaveStale, ...others] = ready;
  for (const [index, row] of [stayStale!, leaveStale!].entries()) {
    const amount = row.baseline?.amount;
    if (!amount) continue;
    const change = await proposeOffCycleChange(as, {
      newId: story.id(`compensation:review:merit:off-cycle:${index}`),
      relationshipId: row.relationshipId,
      effectiveDate: story.date({ days: 10 }),
      reasonCode: null,
      basePay: { amount: resolveNewPay(amount, { adjustment: index === 0 ? '1' : '6' }), payUnit: row.baseline?.payUnit ?? 'monthly' },
      justification: index === 0 ? 'Ajuste de função antes do ciclo anual.' : 'Equiparação com a nova tabela da fábrica.',
    });
    const sent = await submitOffCycleChange(as, { id: change.id }, { expectedVersion: change.version });
    if (sent.approvalCaseId) await approve(ctx, story, sent.approvalCaseId);
  }
  const communicated = others.slice(0, 2).map(row => row.id);
  await asPersona(ctx, { story, persona: 'manager', permissions: [...PLANNER_PERMISSIONS] }, planner => markCommunicated(planner, { participantIds: communicated }));
  await release(as, { rowIds: ready.filter(row => !communicated.includes(row.id)).map(row => row.id) });
  const after = await reviewRows(as, { id: reviewId });
  const keep = after.find(row => row.id === stayStale!.id);
  if (keep?.landing === 'stale') await resolveStaleRow(as, { participantId: keep.id, resolution: 'keep', reason: 'Mantém o valor aprovado no pacote; o ajuste fora do ciclo fica absorvido.' }, { expectedVersion: keep.version });
  const exclude = after.find(row => row.id === leaveStale!.id);
  if (exclude?.landing === 'stale') await resolveStaleRow(as, { participantId: exclude.id, resolution: 'exclude', reason: 'A alteração fora do ciclo já cobre o reajuste deste ano.' }, { expectedVersion: exclude.version });
}

export const demo = {
  async seed(ctx: CommandContext, story: DemoStory): Promise<void> {
    try {
      await asPersona(ctx, { story, persona: 'administrator', permissions: [...SPECIALIST_PERMISSIONS] }, as => seed(ctx, as, story));
    }
    catch (error) {
      if (!skippable(error)) throw error;
    }
    await asPersona(ctx, { story, persona: 'administrator', permissions: [...SPECIALIST_PERMISSIONS, REQUEST] }, as => seedRequests(ctx, as, story));
    await seedPeopleReview(ctx, story);
  },
};
