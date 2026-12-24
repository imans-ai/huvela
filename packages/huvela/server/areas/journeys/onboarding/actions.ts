/**
 * The Journey Actions onboarding provides, registered with the engine from this group's composition
 * file. Each starts its record when the Journey opens (or is released) and answers whether it is
 * done; none has anything to reverse.
 *
 * - `journeys.first_day_brief`: an empty First-day Brief; done once it is released.
 * - `journeys.choose_buddy`: done once someone holds the Journey Role `buddy`.
 * - `journeys.check_in` (parameter `milestone`, days after the start date): a scheduled Check-in;
 *   done once it is held or skipped.
 * - `journeys.policy_acceptances`: done once the newcomer has no Acceptance left to give. The
 *   `documents` kernel answers that only to the newcomer, so the item's Task (the newcomer's) is
 *   checked when they complete it; to anyone else it reads `open` until then. Adding the newcomer
 *   to the member lists of the Policy Documents whose Audience matches is the `documents` and
 *   `audience` kernels' work at publication, not this action's.
 */
import { and, eq, isNull } from 'drizzle-orm';
import { linkedPersonOf } from '../../../kernel/access';
import { pendingAcceptanceCount } from '../../../kernel/documents';
import type { OperationContext } from '../../../kernel/http';
import type { Id } from '../../../kernel/ids';
import { findJourney } from '../engine/journeys';
import { journeysJourneyRole } from '../engine/schema';
import type { JourneyActionDefinition, JourneyActionStatus } from '../engine/ports';
import { ensureBrief } from './briefs';
import { findCheckIn, scheduleCheckIn } from './check-ins';
import { isMilestone } from './domain/model';
import { ACTIONS, BUDDY_ROLE, refuse } from './kinds';
import { journeysBrief } from './schema';

const nothingToReverse = async () => 'nothing_to_reverse' as const;

export const briefAction: JourneyActionDefinition = {
  key: ACTIONS.brief,
  owner: 'journeys',
  statutory: false,
  params: {},
  async start(ctx, input) {
    const brief = await ensureBrief(ctx, await findJourney(ctx, input.journeyId));
    return brief.id;
  },
  async status(ctx, ref): Promise<JourneyActionStatus> {
    const [row] = await ctx.tx.select({ releasedAt: journeysBrief.releasedAt }).from(journeysBrief)
      .where(and(eq(journeysBrief.organizationId, ctx.organization.id), eq(journeysBrief.id, ref as Id)));
    if (!row) return 'cancelled';
    return row.releasedAt ? 'done' : 'open';
  },
  reverse: nothingToReverse,
};

export const buddyAction: JourneyActionDefinition = {
  key: ACTIONS.buddy,
  owner: 'journeys',
  statutory: false,
  params: {},
  async start(_ctx, input) {
    return input.journeyId;
  },
  async status(ctx, ref): Promise<JourneyActionStatus> {
    const [held] = await ctx.tx.select({ id: journeysJourneyRole.id }).from(journeysJourneyRole)
      .where(and(eq(journeysJourneyRole.organizationId, ctx.organization.id), eq(journeysJourneyRole.journeyId, ref as Id), eq(journeysJourneyRole.role, BUDDY_ROLE), isNull(journeysJourneyRole.endedAt)));
    return held ? 'done' : 'open';
  },
  reverse: nothingToReverse,
};

export const checkInAction: JourneyActionDefinition = {
  key: ACTIONS.checkIn,
  owner: 'journeys',
  statutory: false,
  params: { milestone: 'number' },
  async start(ctx, input) {
    const milestone = input.params.milestone;
    if (!isMilestone(milestone)) throw refuse('invalid_input', 'milestone', ['params', 'milestone']);
    const row = await scheduleCheckIn(ctx, await findJourney(ctx, input.journeyId), milestone);
    return row.id;
  },
  async status(ctx, ref): Promise<JourneyActionStatus> {
    const row = await findCheckIn(ctx, ref as Id).catch(() => null);
    if (!row) return 'cancelled';
    return row.state === 'scheduled' ? 'open' : 'done';
  },
  reverse: nothingToReverse,
};

/** Whether the viewer is the Person a policy item is about. */
async function isThePerson(ctx: OperationContext, personId: string): Promise<boolean> {
  return (await linkedPersonOf(ctx)) === personId;
}

export const policiesAction: JourneyActionDefinition = {
  key: ACTIONS.policies,
  owner: 'journeys',
  statutory: false,
  params: {},
  async start(ctx, input) {
    return (await findJourney(ctx, input.journeyId)).personId;
  },
  async status(ctx, ref): Promise<JourneyActionStatus> {
    if (!(await isThePerson(ctx, ref))) return 'open';
    return (await pendingAcceptanceCount(ctx, {})) === 0 ? 'done' : 'open';
  },
  reverse: nothingToReverse,
};

export const onboardingActions = [briefAction, buddyAction, checkInAction, policiesAction] as const;
