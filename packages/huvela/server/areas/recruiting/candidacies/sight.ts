/**
 * What each viewer sees of the Candidacies they reach: the role projection of `domain/model.ts`
 * over the facts it needs, the furthest stage kind each Candidacy reached and the Opening's
 * identity setting, narrowed by what the access module's Data Classes kept (contacts only with
 * `personal_identity`). Every read of the area builds its views through here.
 */
import { and, eq, inArray } from 'drizzle-orm';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { STAGE_KINDS, type StageKind } from '../configuration/domain/model';
import { recruitingOpening } from '../openings/schema';
import type { ReachedCandidacy } from './access';
import { type Sight, identityRevealed, kindRank, sightOf } from './domain/model';
import { ownScorecardsSubmitted } from './ports';
import { recruitingCandidacyTransition } from './schema';

/** The furthest stage kind each Candidacy entered, by its transitions (never inferred from a skip). */
export async function furthestKinds(ctx: OperationContext, candidacyIds: readonly Id[]): Promise<ReadonlyMap<Id, StageKind>> {
  const out = new Map<Id, StageKind>();
  if (candidacyIds.length === 0) return out;
  const rows = await ctx.tx.select({ candidacyId: recruitingCandidacyTransition.candidacyId, kind: recruitingCandidacyTransition.toKind }).from(recruitingCandidacyTransition)
    .where(and(eq(recruitingCandidacyTransition.organizationId, ctx.organization.id), inArray(recruitingCandidacyTransition.candidacyId, [...candidacyIds])));
  for (const row of rows) {
    if (row.kind === null) continue;
    const known = out.get(row.candidacyId);
    if (known === undefined || kindRank(row.kind) > kindRank(known)) out.set(row.candidacyId, row.kind);
  }
  return out;
}

/** Whether the value is a stage kind (for kinds read back from JSON). */
export const isStageKind = (value: unknown): value is StageKind => typeof value === 'string' && (STAGE_KINDS as readonly string[]).includes(value);

/** Each reached Candidacy's sight, with contacts kept only where the access module kept `personal_identity`. */
export async function sightsOf(ctx: OperationContext, reached: readonly ReachedCandidacy[]): Promise<ReadonlyMap<Id, Sight>> {
  if (reached.length === 0) return new Map();
  const settings = await ctx.tx.select({ id: recruitingOpening.id, until: recruitingOpening.identityHiddenUntil }).from(recruitingOpening)
    .where(and(eq(recruitingOpening.organizationId, ctx.organization.id), inArray(recruitingOpening.id, [...new Set(reached.map(item => item.row.openingId))])));
  const revealAt = new Map(settings.map(row => [row.id, row.until]));
  const furthest = await furthestKinds(ctx, reached.map(item => item.row.id));
  const submitted = await ownScorecardsSubmitted(ctx, reached.filter(item => item.role === 'interviewer').map(item => item.row.id));
  return new Map(reached.map((item) => {
    const revealed = identityRevealed(revealAt.get(item.row.openingId) ?? null, furthest.get(item.row.id) ?? null);
    const sight = sightOf(item.role, { identityRevealed: revealed, scorecardSubmitted: submitted.has(item.row.id) });
    return [item.row.id, { ...sight, contacts: sight.contacts && item.contacts }] as const;
  }));
}

/** The widest sight a viewer has of a Person over the Candidacies they reach, or `null` when they reach none. */
export function widestSight(sights: readonly Sight[]): Sight | null {
  if (sights.length === 0) return null;
  const keys = Object.keys(sights[0]!) as (keyof Sight)[];
  return Object.fromEntries(keys.map(key => [key, sights.some(sight => sight[key])])) as unknown as Sight;
}
