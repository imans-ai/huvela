/**
 * What the viewer's screens need about their own access: the gate composable's summary, whether
 * the first administrator claim is open, and the people picker of the link form.
 */
import { HuvelaError } from '../errors';
import { type OperationContext, defineQuery } from '../http';
import type { Id } from '../ids';
import { type PersonMatch, people } from '../people-port';
import { isDemoOrganization } from '../seeding';
import type { LocalDate } from '../time';
import { acceptedGrantIds } from './acceptance';
import { capabilitiesOpenIn } from './capabilities';
import { accessContext } from './context';
import { GRANT_ONLY_CAPABILITIES, grantInForce, needsAcceptance } from './domain/rules';
import type { ActorStage } from './domain/stage';
import { type GrantView, currentGrantsOf, hasAnyGrant } from './grants';
import { personNames } from './links';
import { requireManage } from './profiles';

export interface MyAccess {
  readonly userId: string | null;
  readonly person: { readonly id: Id; readonly name: string | null } | null;
  /** The viewer's Actor Stage (ADR 0081); `null` when they are linked to no Person. */
  readonly stage: ActorStage | null;
  /**
   * Under `pre_hire` or `former`, the only capabilities the stage opens; `null` for a worker or a
   * viewer linked to no Person, whom no stage confines.
   */
  readonly stageCapabilities: readonly string[] | null;
  /** Whether the linked Person manages anyone today (the reporting-line rule reaches someone). */
  readonly managesSomeone: boolean;
  /** The viewer's Grants in force or scheduled. */
  readonly grants: readonly GrantView[];
  /** Capability codes some Grant in force names (a Grant waiting for its holder's Acceptance names none). */
  readonly grantCapabilities: readonly string[];
  /** Capabilities no derived rule reaches: only a Grant naming them opens them. */
  readonly grantOnly: readonly string[];
  /** Whether the viewer may claim the administrator profile (first run). */
  readonly canClaim: boolean;
  readonly canBreakGlass: boolean;
  /** A demo Organization, where the persona switcher works. */
  readonly demo: boolean;
}

async function managesSomeone(ctx: OperationContext, relationshipIds: readonly Id[], on: LocalDate): Promise<boolean> {
  try {
    for (const relationshipId of relationshipIds) {
      if ((await people(ctx).reports(ctx, { managerRelationshipId: relationshipId, on, depth: 1 })).length > 0) return true;
    }
    return false;
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return false;
    throw error;
  }
}

/** The viewer's own access: their link, Grants and what the gate composable needs. */
export const myAccess = defineQuery('access.mine', async (ctx, _input: Record<string, never>): Promise<MyAccess> => {
  const context = await accessContext(ctx);
  const now = ctx.clock.now();
  const names = await personNames(ctx, context.personId ? [context.personId] : []);
  const accepted = await acceptedGrantIds(ctx, { grants: context.grants, personId: context.personId, now });
  const giving = context.grants.filter(grant => grantInForce(grant, now) && (!needsAcceptance(grant) || accepted.includes(grant.id)));
  return {
    userId: context.userId,
    person: context.personId ? { id: context.personId, name: names.get(context.personId) ?? null } : null,
    stage: context.stage,
    stageCapabilities: context.stage === null || context.stage === 'worker' ? null : capabilitiesOpenIn(context.stage),
    managesSomeone: await managesSomeone(ctx, context.relationshipIds, context.today),
    grants: context.userId ? await currentGrantsOf(ctx, context.userId) : [],
    grantCapabilities: [...new Set(giving.flatMap(grant => grant.capabilities))].sort(),
    grantOnly: [...GRANT_ONLY_CAPABILITIES],
    canClaim: ctx.can('huvela.access.manage') && context.userId !== null && !(await hasAnyGrant(ctx)),
    canBreakGlass: ctx.can('huvela.access.break_glass'),
    demo: await isDemoOrganization(ctx),
  };
});

/** Persons whose names match, for the link form's picker (needs `huvela.access.manage`). */
export const searchPeople = defineQuery('access.searchPeople', async (ctx, input: { text: string }): Promise<readonly PersonMatch[]> => {
  requireManage(ctx);
  const text = input.text.trim();
  if (text.length < 2) return [];
  const context = await accessContext(ctx);
  try {
    return await people(ctx).search(ctx, { text, on: context.today, limit: 20 });
  }
  catch (error) {
    if (HuvelaError.is(error, 'unsupported')) return [];
    throw error;
  }
});
