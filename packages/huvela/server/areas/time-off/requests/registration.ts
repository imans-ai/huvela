/**
 * What the group registers at boot, called from its composition file: its subject kind, the Request
 * Type `time-off.request` with its effect, its notification types, and how the derived rules reach
 * the area's own `huvela.time_off.request`: the worker asks for themself and a manager for a
 * current report (`write` under both rules), and both read what they asked for and the balances it
 * draws on. It is open to workers only (ADR 0081): a pre-hire or a former worker neither asks nor
 * reads through it. `huvela.self.use` and `huvela.team.use` stay the access kernel's.
 */
import { registerCapability } from '../../../kernel/access';
import { registerRequestType } from '../../../kernel/approvals';
import { subjectKinds } from '../../../kernel/ids';
import { registerNotificationType } from '../../../kernel/notifications';
import { REQUEST } from '../entitlements/access';
import { requestKind } from './kinds';
import { requestDecidedType, requestForYouType, teamMemberAwayType } from './notices';
import { timeOffRequestType } from './request-type';
import { reachSettingKind } from './reach';

export function registerRequests(): void {
  subjectKinds.register(requestKind, 'time-off');
  subjectKinds.register(reachSettingKind, 'time-off');
  registerRequestType(timeOffRequestType);
  registerNotificationType(requestDecidedType);
  registerNotificationType(requestForYouType);
  registerNotificationType(teamMemberAwayType);
  registerCapability(REQUEST, { owner: 'time-off', self: 'write', manager: 'write' });
}
