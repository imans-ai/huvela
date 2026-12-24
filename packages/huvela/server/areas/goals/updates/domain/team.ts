/**
 * The order of My team's goals: one row per report, ordered by
 * what needs action and never by progress, attainment or any score. Pure.
 *
 * A row's flags, most urgent first: the manager changed (the goals are the new manager's to review),
 * a stale goal, a goal declared at risk or off track, no goal in an open cycle, no status declared
 * yet; then the rest. Rows with the same most urgent flag keep the order of their names.
 */

export const TEAM_FLAGS = ['manager_changed', 'stale', 'at_risk', 'no_plan', 'not_reported'] as const;
export type TeamFlag = (typeof TEAM_FLAGS)[number];

export interface RankedRow {
  readonly flags: readonly TeamFlag[];
  /** The name the row sorts by (the `sort` display name). */
  readonly sortName: string;
}

/** The rank of a row: the position of its most urgent flag, or the number of flags when it has none. */
export function rankOf(row: Pick<RankedRow, 'flags'>): number {
  const positions = row.flags.map(flag => TEAM_FLAGS.indexOf(flag));
  return positions.length === 0 ? TEAM_FLAGS.length : Math.min(...positions);
}

/** The rows in the order My team shows them. */
export function orderTeam<R extends RankedRow>(rows: readonly R[]): R[] {
  return [...rows].sort((a, b) => rankOf(a) - rankOf(b) || b.flags.length - a.flags.length || a.sortName.localeCompare(b.sortName));
}
