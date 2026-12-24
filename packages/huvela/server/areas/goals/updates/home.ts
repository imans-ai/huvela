/**
 * The Home cards of the `updates` group: counts and one next action, never a title of anyone's
 * goal, hidden when there is nothing to act on.
 *
 * - `goals.mine`: the updates the viewer owes in the current slot and their stale goals.
 * - `goals.team`: for a manager, their reports' stale goals, goals at risk or off track, and the
 *   reports whose manager changed (goals to review); hidden for someone with no reports.
 */
import { accessContext } from '../../../kernel/access';
import type { OperationContext } from '../../../kernel/http';
import { GOALS_USE } from '../cycles/kinds';
import { dutiesOf } from './reminders';
import { teamGoals } from './team';

export interface MineCardData {
  readonly updatesDue: number;
  readonly stale: number;
}

export interface TeamCardData {
  readonly stale: number;
  readonly atRisk: number;
  readonly toReview: number;
}

export async function mineCardData(ctx: OperationContext): Promise<MineCardData> {
  const viewer = await accessContext(ctx);
  if (!ctx.can(GOALS_USE) || viewer.personId === null) return { updatesDue: 0, stale: 0 };
  const duties = await dutiesOf(ctx, viewer.personId);
  return { updatesDue: duties.filter(duty => duty.owed && !duty.stale).length, stale: duties.filter(duty => duty.stale).length };
}

export async function teamCardData(ctx: OperationContext): Promise<TeamCardData | null> {
  if (!ctx.can(GOALS_USE)) return null;
  const team = await teamGoals(ctx, {});
  if (team.rows.length === 0) return null;
  return {
    stale: team.rows.reduce((sum, row) => sum + row.counts.stale, 0),
    atRisk: team.rows.reduce((sum, row) => sum + row.counts.atRisk, 0),
    toReview: team.rows.filter(row => row.flags.includes('manager_changed')).length,
  };
}

export const hasSomething = (data: MineCardData | TeamCardData | null): boolean =>
  data !== null && Object.values(data).some(value => value > 0);
