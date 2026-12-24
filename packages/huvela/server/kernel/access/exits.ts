/**
 * The manager exit predicate: the one named exception to "authority is evaluated as of today". A
 * manager's turnover counts people who are no longer in the manager's organisation; no derived rule
 * reaches them, so the manager lens counts them through this predicate and reads none of them.
 *
 * The predicate holds for the relationships that ended inside the window and whose last active day
 * was inside a unit subtree the manager heads today, or that reported to the manager on that day.
 * It is a condition for a count: it is exposed to the `analytics` kernel only, and nothing is ever
 * read through it.
 *
 * Who left whose organisation is the people area's knowledge: it serves the port below
 * (`registerManagerExits`, from the composition root). Without it the predicate is `unsupported`;
 * a test provides a fake. This module adds the checks: the session holds `huvela.team.use`, the
 * manager is one of the actor's own relationships in force today, and the window is a closed
 * interval of days that does not end after today.
 */
import type { SQL } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { HuvelaError } from '../errors';
import type { OperationContext } from '../http';
import type { Id } from '../ids';
import type { LocalDate } from '../time';
import { accessContext } from './context';
import { noAccess, noPermission, refuse } from './errors';

/** A closed interval of days. */
export interface ExitWindow {
  readonly from: LocalDate;
  readonly until: LocalDate;
}

export interface ManagerExitsPort {
  /**
   * The relationships ended inside `window` whose last active day was inside a unit subtree
   * `managerRelationshipId` heads on `today`, or that reported to it on their last active day, as a
   * condition on a column of relationship ids.
   */
  exitsWhere(ctx: OperationContext, input: {
    readonly managerRelationshipId: Id;
    readonly today: LocalDate;
    readonly window: ExitWindow;
    readonly column: AnyPgColumn;
  }): Promise<SQL>;
}

let served: ManagerExitsPort | null = null;

/** Registers the adapter, from a composition file. Returns what puts the previous one back, for tests. */
export function registerManagerExits(port: ManagerExitsPort): () => void {
  const previous = served;
  served = port;
  return () => {
    if (served === port) served = previous;
  };
}

/** The capability the manager lens rides on. */
const TEAM_CAPABILITY = 'huvela.team.use';

/**
 * The manager exit predicate over a column of relationship ids, for `analytics` to count leavers of
 * the manager lens. `no_permission` without `huvela.team.use`; `no_access` (`not_own_relationship`)
 * when the manager is not one of the actor's relationships today; `invalid_input` for a window that
 * runs backwards or past today; `unsupported` while nobody serves the port.
 */
export async function managerExitPredicate(
  ctx: OperationContext,
  input: { readonly managerRelationshipId: Id; readonly window: ExitWindow; readonly column: AnyPgColumn },
): Promise<SQL> {
  if (!ctx.can(TEAM_CAPABILITY)) throw noPermission(TEAM_CAPABILITY);
  const context = await accessContext(ctx);
  if (!context.relationshipIds.includes(input.managerRelationshipId)) throw noAccess('not_own_relationship');
  if (input.window.until < input.window.from || input.window.until > context.today) throw refuse('invalid_input', 'exit_window', ['window']);
  if (served === null) throw new HuvelaError('unsupported', { message: 'No adapter serves the manager exit predicate' });
  return served.exitsWhere(ctx, { managerRelationshipId: input.managerRelationshipId, today: context.today, window: input.window, column: input.column });
}
