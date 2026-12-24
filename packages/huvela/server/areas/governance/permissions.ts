/**
 * The Host Permissions of the governance area (declared in `manifest/governance.ts`) and the checks
 * its entry point makes. Checked inside the entry point, not only by routes, because what the logs
 * and requests reveal must stay closed whoever calls them. Holds, disposal and the processing record
 * use the privacy kernel's own Permissions, which that kernel checks.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { OperationContext } from '../../kernel/http';
import { noPermission } from './errors';

export const GOVERNANCE_VIEW: PermissionCode = 'huvela.governance.view';
export const REQUESTS_MANAGE: PermissionCode = 'huvela.requests.manage';
export const INCIDENTS_MANAGE: PermissionCode = 'huvela.incidents.manage';
export const AUDIT_VIEW: PermissionCode = 'huvela.audit.view';

/**
 * The Ethics channel's handlers: they configure the channel, read its referrals and take them up.
 * No other Permission reads a referral, `huvela.governance.view` and break-glass included.
 */
export const ETHICS_HANDLE: PermissionCode = 'huvela.ethics.handle';

/**
 * The capability whose population decides which Persons' requests, consents and log rows a viewer
 * sees: the Persons they may see at all. A viewer without it sees rows about no Person only.
 */
export const PEOPLE_VIEW: PermissionCode = 'huvela.people.view';

export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw noPermission(permission);
}

/** Reading requests, consents and incidents: `view`, or the matching `manage`. */
export function requireView(ctx: OperationContext, manage: PermissionCode): void {
  if (!ctx.can(GOVERNANCE_VIEW) && !ctx.can(manage)) throw noPermission(GOVERNANCE_VIEW);
}

/** The user acting, for the `*_by` columns; a machine principal acts as its user or under its label. */
export function actorId(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}
