import { and, desc, eq, inArray } from 'drizzle-orm';
import { caseTrail } from '../../../kernel/approvals';
import { HuvelaError } from '../../../kernel/errors';
import { defineQuery, type OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import { type ReachedCandidacy, reachedCandidacies } from '../candidacies/access';
import { recruitingCandidacy } from '../candidacies/schema';
import { advancedCandidacies } from '../candidacies/ports';
import { sightsOf } from '../candidacies/sight';
import { findOpening, liveStages } from '../openings/openings';
import { slotsOf } from '../requisitions/requisitions';
import { covers, grantScopes } from '../requisitions/scope';
import { type OfferRow, currentTerms, findOffer } from './offers';
import { OPEN_STATES, recruitingOffer } from './schema';
import { MANAGE, noPermission, type OfferTerms } from './terms';

export interface OfferView {
  readonly id: Id;
  readonly candidacyId: Id;
  readonly openingId: Id;
  readonly candidateName: string | null;
  readonly slotId: Id;
  readonly state: OfferRow['state'];
  readonly version: number;
  readonly revision: number;
  readonly approvalCaseId: Id | null;
  readonly letterId: Id | null;
  readonly hiringCaseId: Id | null;
  readonly terms: OfferTerms | null;
}

function mayReadPay(ctx: OperationContext, candidate: ReachedCandidacy): boolean {
  return candidate.pay && ctx.can('huvela.candidate_pay.read');
}

async function views(ctx: OperationContext, candidates: readonly ReachedCandidacy[], rows: readonly OfferRow[]): Promise<OfferView[]> {
  const sights = await sightsOf(ctx, candidates);
  const byId = new Map(candidates.map(candidate => [candidate.row.id, candidate]));
  const names = await people(ctx).displayNames(ctx, { personIds: candidates.filter(candidate => sights.get(candidate.row.id)?.name).map(candidate => candidate.row.personId), purpose: 'everyday' });
  const out: OfferView[] = [];
  for (const row of rows) {
    const reached = byId.get(row.candidacyId);
    if (!reached) continue;
    const pay = mayReadPay(ctx, reached);
    out.push({ id: row.id, candidacyId: row.candidacyId, openingId: reached.row.openingId, slotId: row.slotId,
      state: row.state, revision: row.revision, version: row.version, approvalCaseId: pay ? row.approvalCaseId : null,
      letterId: pay ? row.letterId : null, hiringCaseId: pay ? row.hiringCaseId : null, terms: pay ? await currentTerms(ctx, row) : null,
      candidateName: sights.get(row.candidacyId)?.name ? names.get(reached.row.personId) ?? null : null });
  }
  return out;
}

export const offers = defineQuery('recruiting.offers', async (ctx, input: { candidacyId?: Id }): Promise<OfferView[]> => {
  if (!ctx.can(MANAGE)) throw noPermission(MANAGE);
  const scopes = await grantScopes(ctx, MANAGE);
  const reached = (await reachedCandidacies(ctx, input.candidacyId ? eq(recruitingCandidacy.id, input.candidacyId) : undefined))
    .filter(candidate => candidate.granted && covers(scopes, candidate.row));
  if (reached.length === 0) return [];
  const rows = await ctx.tx.select().from(recruitingOffer).where(and(eq(recruitingOffer.organizationId, ctx.organization.id), inArray(recruitingOffer.candidacyId, reached.map(candidate => candidate.row.id))))
    .orderBy(desc(recruitingOffer.createdAt), desc(recruitingOffer.id));
  return views(ctx, reached, rows);
});

export const offer = defineQuery('recruiting.offer', async (ctx, input: { id: Id }): Promise<OfferView> => {
  const row = await findOffer(ctx, input.id);
  const reached = (await reachedCandidacies(ctx, eq(recruitingCandidacy.id, row.candidacyId))).filter(candidate => candidate.role !== 'interviewer');
  const [visible] = await views(ctx, reached, [row]);
  if (!visible) {
    throw new HuvelaError('not_found', { params: { subject: 'offer' }, message: 'recruiting: no offer' });
  }
  return visible;
});

/** Eligible candidacies and authorised slots in the recruiter's scope; no raw identity inputs. */
export const offerChoices = defineQuery('recruiting.offerChoices', async (ctx, _input: Record<string, never>) => {
  if (!ctx.can(MANAGE)) throw noPermission(MANAGE);
  const scopes = await grantScopes(ctx, MANAGE);
  const reached = (await reachedCandidacies(ctx, eq(recruitingCandidacy.state, 'active')))
    .filter(candidate => candidate.granted && mayReadPay(ctx, candidate) && covers(scopes, candidate.row));
  if (reached.length === 0) return [];
  const ids = reached.map(({ row }) => row.id);
  const advanced = await advancedCandidacies(ctx, ids);
  const occupied = await ctx.tx.select({ id: recruitingOffer.candidacyId }).from(recruitingOffer).where(and(
    eq(recruitingOffer.organizationId, ctx.organization.id), inArray(recruitingOffer.candidacyId, ids), inArray(recruitingOffer.state, OPEN_STATES),
  ));
  const stages = await liveStages(ctx, [...new Set(reached.map(({ row }) => row.openingId))]);
  const offerStages = new Set(stages.filter(stage => stage.kind === 'offer').map(stage => stage.id));
  const eligible = reached.filter(({ row }) => advanced.has(row.id) && offerStages.has(row.stageId) && !occupied.some(({ id }) => id === row.id));
  const sights = await sightsOf(ctx, eligible);
  const names = await people(ctx).displayNames(ctx, { personIds: eligible.filter(({ row }) => sights.get(row.id)?.name).map(({ row }) => row.personId), purpose: 'everyday' });
  const choices: { id: Id; candidateName: string | null; opening: string; slots: { id: Id; ordinal: number }[] }[] = [];
  for (const { row } of eligible) {
    const opening = await findOpening(ctx, row.openingId);
    if (opening.state !== 'open') continue;
    const slots = (await slotsOf(ctx, [opening.requisitionId])).filter(slot => slot.state === 'authorised').map(({ id, ordinal }) => ({ id, ordinal }));
    if (slots.length > 0) choices.push({ id: row.id, candidateName: sights.get(row.id)?.name ? names.get(row.personId) ?? null : null, opening: opening.title, slots });
  }
  return choices;
});

export const approvalSummary = defineQuery('recruiting.approvalSummary', async (ctx, input: { id: Id }) => {
  const visible = await offer(ctx, input);
  return visible.approvalCaseId ? caseTrail(ctx, { caseId: visible.approvalCaseId }) : null;
});

export async function authorizeOfferDocument(ctx: OperationContext, input: { subjectId: Id }): Promise<'allowed' | 'denied'> {
  if (!ctx.can('huvela.candidate_pay.read')) return 'denied';
  try {
    return (await offer(ctx, { id: input.subjectId })).terms ? 'allowed' : 'denied';
  }
  catch (error) {
    if (error instanceof Error && ('code' in error) && (error.code === 'not_found' || error.code === 'no_access')) return 'denied';
    throw error;
  }
}
