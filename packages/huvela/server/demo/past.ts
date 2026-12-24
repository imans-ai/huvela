/**
 * The story's past: a seed writes a record as of an earlier instant (a survey
 * Round opened, answered, closed and released two quarters ago) through the same commands as any
 * other, so its audit events, outbox events and due work carry that instant.
 *
 * `at(ctx, when, (past) => …)` calls `write` with a copy of the seed's context whose clock reads
 * `when`; every command called with `past` joins the load's one transaction. The seam's rules:
 *
 * - Only inside the demo load: anywhere else it is refused, so it cannot backdate a real write.
 * - Only the past: `when` after the load's own "now" is refused, also from inside another `at`.
 * - A date (`story.date({ months: -6 })`) means 09:00 in São Paulo that day; give an Instant for
 *   another time. Several steps of one past (opened, then closed) are several `at` calls; an `at`
 *   inside another reads its own instant.
 * - The seed order is unchanged: `at` runs `write` at once, inside the seed that calls it.
 */
import { HuvelaError } from '../kernel/errors';
import { type CommandContext, withClock } from '../kernel/http';
import { Instant, LocalDate, LocalTime, TimeZone, fixedClock } from '../kernel/time';

/** The name of the runner's command: the only operation `at` runs inside. */
const LOAD_OPERATION = 'demo.load';
const STORY_ZONE = TimeZone.parse('America/Sao_Paulo');
const STORY_TIME = LocalTime.of(9, 0);

/** The load's own "now" for each context `at` made, so a nested `at` is checked against it. */
const presentOf = new WeakMap<CommandContext, Instant>();

/** Runs `write` with a context whose clock reads `when` (an Instant, or a date at 09:00 in São Paulo). */
export async function at<T>(ctx: CommandContext, when: Instant | LocalDate, write: (past: CommandContext) => Promise<T>): Promise<T> {
  if (ctx.operation !== LOAD_OPERATION) {
    throw new HuvelaError('unsupported', { message: `at() writes the demo story's past inside its load only, not in ${ctx.operation}` });
  }
  const present = presentOf.get(ctx) ?? ctx.clock.now();
  const instant = LocalDate.is(when) ? Instant.fromLocal(when, STORY_TIME, STORY_ZONE, 'compatible') : when;
  if (Instant.isAfter(instant, present)) {
    throw new HuvelaError('invalid_input', { message: `at() writes the past only: ${instant} is after the load's ${present}` });
  }
  const past = withClock(ctx, fixedClock(instant));
  presentOf.set(past, present);
  return write(past);
}
