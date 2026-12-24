/**
 * Who may draft and change goals (ADR 0111), decided here and nowhere else:
 *
 * - a person goal: its owner (the self rule), the current manager (the reporting-line rule, as of
 *   today: a former manager keeps nothing), or a Goals Steward whose Grant covers the relationship
 *   and `performance`; the access module decides, so a Grant never writes about its holder;
 * - a unit goal: the Unit Head of the unit today, the Accountable of an existing goal, or a Steward
 *   whose Grant covers the unit;
 * - an Organization goal: a Steward whose Grant covers the whole Organization, or the Accountable
 *   of an existing goal.
 */
import type { PermissionCode } from '@imans/app-kit';
import { accessContext, authorize, scopesOf } from '../../../kernel/access';
import { HuvelaError } from '../../../kernel/errors';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { people } from '../../../kernel/people-port';
import type { LocalDate } from '../../../kernel/time';
import { GOALS_CONFIDENTIAL, GOALS_MANAGE, GOALS_USE } from '../cycles/kinds';
import type { OwnerKind } from './domain/model';

/** How the actor holds authority over a goal or an owner's plan. */
export type Authority = 'owner' | 'manager' | 'accountable' | 'unit_head' | 'steward';

/** The facts of an owner (and of the goal's Accountable, for an existing goal). */
export interface OwnerFacts {
  readonly kind: OwnerKind;
  readonly unitId: Id | null;
  readonly relationshipId: Id | null;
  readonly personId: Id | null;
  readonly legalEntityId: Id | null;
  /** For an existing collective goal: its Accountable's Person. */
  readonly accountablePersonId?: Id | null;
}

const refusedAccess = (error: unknown) => error instanceof HuvelaError && (error.code === 'no_access' || error.code === 'no_permission');

/** The rule that lets the actor write `performance` about a relationship under a capability, or `null`. */
async function writeRule(ctx: OperationContext, capability: PermissionCode, owner: OwnerFacts): Promise<Authority | null> {
  if (!ctx.can(capability)) return null;
  try {
    const decision = await authorize(ctx, {
      capability,
      subject: { personId: owner.personId, relationshipId: owner.relationshipId, legalEntityId: owner.legalEntityId },
      classes: ['performance'],
    });
    if ('grantId' in decision.allowedBy) return 'steward';
    if (decision.allowedBy.rule === 'access.self') return 'owner';
    if (decision.allowedBy.rule === 'access.reporting_line') return 'manager';
    return null;
  }
  catch (error) {
    if (refusedAccess(error)) return null;
    throw error;
  }
}

/** Whether a Grant of the actor giving `capability` covers a unit (with the units above it), or the whole Organization (`unitId` null). */
export async function grantCovers(ctx: OperationContext, capability: PermissionCode, unitId: Id | null): Promise<boolean> {
  if (!ctx.can(capability)) return false;
  const { scopes } = await scopesOf(ctx, { capability });
  return scopes.some(scope => scope.legalEntityIds === null && (scope.unitIds === null || (unitId !== null && scope.unitIds.includes(unitId))));
}

/** Whether the actor holds `huvela.goals.confidential` through a Grant covering the owner. */
export async function holdsConfidential(ctx: OperationContext, owner: OwnerFacts): Promise<boolean> {
  if (!ctx.can(GOALS_CONFIDENTIAL)) return false;
  if (owner.kind === 'relationship') return (await writeRule(ctx, GOALS_CONFIDENTIAL, owner)) !== null;
  return grantCovers(ctx, GOALS_CONFIDENTIAL, owner.unitId);
}

/**
 * The actor's authority over an owner's goals today, the strongest first for a collective goal
 * (Accountable, Unit Head, Steward), or `null`.
 */
export async function authorityOver(ctx: OperationContext, owner: OwnerFacts, today: LocalDate): Promise<Authority | null> {
  if (owner.kind === 'relationship') {
    return (await writeRule(ctx, GOALS_USE, owner)) ?? (await writeRule(ctx, GOALS_MANAGE, owner));
  }
  const viewer = await accessContext(ctx);
  if (ctx.can(GOALS_USE) && viewer.personId !== null && owner.accountablePersonId === viewer.personId) return 'accountable';
  if (ctx.can(GOALS_USE) && owner.kind === 'org_unit' && owner.unitId !== null && viewer.relationshipIds.length > 0) {
    const head = await people(ctx).unitHead(ctx, { unitId: owner.unitId, on: today });
    if (head !== null && viewer.relationshipIds.includes(head)) return 'unit_head';
  }
  return (await grantCovers(ctx, GOALS_MANAGE, owner.kind === 'org_unit' ? owner.unitId : null)) ? 'steward' : null;
}
