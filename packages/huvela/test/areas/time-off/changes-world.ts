/**
 * Test arrangements for the changes of time off, on top of `./world.ts`: deciding a case as a user,
 * a leave administrator (a Grant of the reference profile, the route of a balance adjustment) and
 * an HR approver of the people area's Movements (a Grant of the HR generalist profile, the route of
 * a termination).
 */
import { decideCase, type Outcome } from '../../../server/kernel/approvals';
import { grantAccess, listProfiles } from '../../../server/kernel/access';
import type { Id } from '../../../server/kernel/ids';
import { type TestContext, accessAdministrator, linkFor, seen } from '../../support';
import { MANAGE, VIEW, type Hired, type World, hire, settle } from './world';

export const BALANCES_ADJUST = 'huvela.time_off.balances_adjust';

/** Decides a case as `user`; a rejection carries a comment. */
export async function decideCaseFor(user: TestContext, caseId: Id, outcome: Extract<Outcome, 'approved' | 'rejected'>): Promise<void> {
  await decideCase(user.ctx, { caseId, outcome, ...(outcome === 'rejected' ? { comment: 'Não neste momento.' } : {}) });
}

/** Gives `user` a Grant of a default Access Profile over every Legal Entity. */
async function grantProfile(w: World, user: TestContext, key: string): Promise<void> {
  const admin = await accessAdministrator(w.t);
  await seen(user);
  const profile = (await listProfiles(admin.ctx, {})).find(item => item.key === key);
  if (!profile) throw new Error(`the reference profile ${key} is not seeded`);
  await grantAccess(admin.ctx, { userId: user.session.user.id, profileId: profile.id, legalEntityIds: null, justification: 'Test Grant of a reference profile', reason: 'Test' });
}

/** A user linked to `person` holding the leave administrator profile, who may ask for and decide balance adjustments. */
export async function leaveAdministrator(w: World, person: Hired, id: string): Promise<TestContext> {
  const user = await w.t.asUser({ id, name: id }, { permissions: [VIEW, MANAGE, BALANCES_ADJUST, 'huvela.approvals.decide'] as never });
  await linkFor(w.t, user, person.personId);
  await grantProfile(w, user, 'time-off.leave_administrator');
  return user;
}

/** An HR approver of the people area's Movements: a new hire's user with a Grant of the HR generalist profile. */
export async function approver(w: World, id: string): Promise<TestContext> {
  const person = await hire(w);
  await settle(w);
  const user = await w.t.asUser({ id, name: id }, { permissions: ['huvela.approvals.decide', 'huvela.movements.manage', 'huvela.people.view'] as never });
  await linkFor(w.t, user, person.personId);
  await grantProfile(w, user, 'hr_generalist');
  return user;
}
