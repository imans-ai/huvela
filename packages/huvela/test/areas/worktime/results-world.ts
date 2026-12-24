/**
 * Test arrangements for the `results` group of `worktime`: a Brazilian company on a manual clock,
 * a manager and a report on the standard schedule (Monday to Friday, 08:00 to 17:00 in São Paulo
 * with a punched hour of break), their sessions, punches recorded at the times a test names, and
 * the outbox and due work run the way the server runs them.
 */
import type { PermissionCode } from '@imans/app-kit';
import { recordPunch } from '../../../server/areas/timeclock';
import { linkPerson } from '../../../server/kernel/access';
import { drainOutbox } from '../../../server/kernel/outbox';
import { Duration } from '../../../server/kernel/quantities';
import { runDue } from '../../../server/kernel/scheduler';
import { Instant, type ManualClock, manualClock } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, grantFor, seen } from '../../support';
import { type Hired, administrator, brazilianEntity, hire } from '../timeclock/world';

/** Saturday 14 November 2026, noon in São Paulo: the days of the week before are settled. */
export const NOW = Instant.parse('2026-11-14T15:00:00Z');

/** An instant in São Paulo's wall time (UTC−3, no daylight saving in 2026). */
export const sp = (date: string, time: string) => Instant.parse(`${date}T${time}:00-03:00`);

export interface ResultsWorld {
  readonly t: TestContext;
  readonly clock: ManualClock;
  readonly legalEntityId: Hired['legalEntityId'];
  readonly manager: Hired;
  readonly report: Hired;
  /** The manager's session: `huvela.team.use` and `huvela.time.acknowledge`. */
  readonly managerSession: TestContext;
  /** The report's session: `huvela.self.use` and `huvela.timeclock.punch`. */
  readonly reportSession: TestContext;
}

let users = 0;

async function session(t: TestContext, hired: Hired, permissions: readonly PermissionCode[]): Promise<TestContext> {
  users += 1;
  const id = `results-user-${users}`;
  const user = await t.asUser({ id, name: id }, { permissions: [...permissions] });
  await seen(user);
  await linkPerson((await accessAdministrator(t)).ctx, { userId: user.session.user.id, personId: hired.personId, reason: 'Test link' });
  return user;
}

/** A company, a manager and one report, with sessions, on a manual clock at `NOW`. */
export async function resultsWorld(): Promise<ResultsWorld> {
  const clock = manualClock(NOW);
  const t = await administrator({ clock });
  await grantFor(t, t, { capabilities: ['huvela.time.view', 'huvela.time.treat'] });
  const legalEntityId = await brazilianEntity(t);
  const manager = await hire(t, { legalEntityId });
  const report = await hire(t, { legalEntityId, managerId: manager.relationshipId });
  const managerSession = await session(t, manager, ['huvela.self.use', 'huvela.team.use', 'huvela.time.acknowledge']);
  const reportSession = await session(t, report, ['huvela.self.use', 'huvela.timeclock.punch']);
  return { t, clock, legalEntityId, manager, report, managerSession, reportSession };
}

let keys = 0;

/** The report punches at each instant, in order, and the clock returns to where it was. */
export async function punchAt(w: ResultsWorld, ...instants: readonly Instant[]): Promise<void> {
  const before = w.clock.now();
  for (const instant of instants) {
    w.clock.set(instant);
    keys += 1;
    await recordPunch(w.reportSession.ctx, { collector: 'web', idempotencyKey: `results-punch-${keys}` });
  }
  w.clock.set(before);
}

/** Delivers the outbox and runs the due work once the recompute's debounce has passed. */
export async function settle(w: ResultsWorld): Promise<void> {
  await drainOutbox(w.t.ctx);
  w.clock.advance(Duration.minutes(2));
  await runDue(w.t.ctx);
  await drainOutbox(w.t.ctx);
}
