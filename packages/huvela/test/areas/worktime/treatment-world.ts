/**
 * Test arrangements for the `treatment` group of `worktime`: a Brazilian company on a manual clock
 * with its reference defaults (the justification reasons and the time administrator profile), a
 * manager and a report on the standard schedule, two time specialists holding the time
 * administrator profile over the company, an outsider, and their sessions. Punches and the
 * outbox go through the results world's helpers.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { Id } from '../../../server/kernel/ids';
import { grantAccess, linkPerson, listProfiles } from '../../../server/kernel/access';
import { defaults as timeclockDefaults } from '../../../server/areas/timeclock/defaults';
import { defaults as worktimeDefaults } from '../../../server/areas/worktime/defaults';
import { defaults as accessDefaults } from '../../../server/kernel/access/defaults';
import { ensureDefaults, registerDefaults } from '../../../server/kernel/seeding';
import { manualClock } from '../../../server/kernel/time';
import { type TestContext, accessAdministrator, grantFor, seen } from '../../support';
import { type Hired, administrator, brazilianEntity, hire } from '../timeclock/world';
import { NOW, type ResultsWorld } from './results-world';

const WORKER: readonly PermissionCode[] = ['huvela.self.use', 'huvela.timeclock.punch', 'huvela.time.request'];
const MANAGER: readonly PermissionCode[] = ['huvela.self.use', 'huvela.team.use', 'huvela.time.request', 'huvela.time.acknowledge', 'huvela.approvals.decide'];
const SPECIALIST: readonly PermissionCode[] = ['huvela.self.use', 'huvela.time.view', 'huvela.time.treat', 'huvela.time.request', 'huvela.approvals.decide'];

export interface TreatmentWorld extends ResultsWorld {
  /** A time specialist (time administrator profile over the company), linked to a hire of their own. */
  readonly hrA: TestContext;
  /** A second time specialist: the second holder of a `disregard`, and who answers a Contest of the first's work. */
  readonly hrB: TestContext;
}

let users = 0;
let registered = false;

/** The reference defaults the world needs, in boot order: access's profiles, the time administrator, the reasons. */
function registerWorldDefaults(): void {
  if (registered) return;
  registered = true;
  registerDefaults('access', accessDefaults);
  registerDefaults('timeclock', timeclockDefaults);
  registerDefaults('worktime', worktimeDefaults);
}

async function session(t: TestContext, hired: Hired, permissions: readonly PermissionCode[]): Promise<TestContext> {
  users += 1;
  const id = `treatment-user-${users}`;
  const user = await t.asUser({ id, name: id }, { permissions: [...permissions] });
  await seen(user);
  await linkPerson((await accessAdministrator(t)).ctx, { userId: user.session.user.id, personId: hired.personId, reason: 'Test link' });
  return user;
}

/** Grants a reference Access Profile, by key, over some Legal Entities. */
export async function grantReference(t: TestContext, holder: TestContext, key: string, legalEntityIds: readonly Id[]): Promise<void> {
  const admin = await accessAdministrator(t);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key);
  if (!profile) throw new Error(`No reference profile ${key}`);
  await grantAccess(admin.ctx, { userId: holder.session.user.id, profileId: profile.id, legalEntityIds, justification: 'Test', reason: 'Test' });
}

/** A company, a manager, a report and two time specialists, with sessions, on a manual clock at `NOW`. */
export async function treatmentWorld(): Promise<TreatmentWorld> {
  registerWorldDefaults();
  const clock = manualClock(NOW);
  const t = await administrator({ clock });
  await ensureDefaults(t.ctx);
  await grantFor(t, t, { capabilities: ['huvela.time.view', 'huvela.time.treat'] });
  const legalEntityId = await brazilianEntity(t);
  const manager = await hire(t, { legalEntityId });
  const report = await hire(t, { legalEntityId, managerId: manager.relationshipId });
  const managerSession = await session(t, manager, MANAGER);
  const reportSession = await session(t, report, WORKER);
  const hrA = await session(t, await hire(t, { legalEntityId }), SPECIALIST);
  const hrB = await session(t, await hire(t, { legalEntityId }), SPECIALIST);
  for (const holder of [hrA, hrB]) await grantReference(t, holder, 'timeclock.time_administrator', [legalEntityId]);
  return { t, clock, legalEntityId, manager, report, managerSession, reportSession, hrA, hrB };
}
