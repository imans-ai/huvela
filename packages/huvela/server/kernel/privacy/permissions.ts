/**
 * The Host Permissions of the privacy module (declared in `manifest/privacy.ts`) and the checks its
 * entry points make. Checked inside the entry points, not only by routes, because the disposal and
 * hold rules must hold whoever calls them.
 */
import type { PermissionCode } from '@imans/app-kit';
import type { OperationContext } from '../http';
import { noPermission } from './errors';

export const PRIVACY_VIEW: PermissionCode = 'huvela.privacy.view';
export const PRIVACY_MANAGE: PermissionCode = 'huvela.privacy.manage';
export const DISPOSAL_APPROVE: PermissionCode = 'huvela.disposal.approve';
export const HOLDS_MANAGE: PermissionCode = 'huvela.holds.manage';
export const RESTRICTED_VIEW: PermissionCode = 'huvela.restricted.view';

export function requirePermission(ctx: OperationContext, permission: PermissionCode): void {
  if (!ctx.can(permission)) throw noPermission(permission);
}

/** Reading the registry, the holds and the batches: `view`, or `manage`. */
export function requireView(ctx: OperationContext): void {
  if (!ctx.can(PRIVACY_VIEW) && !ctx.can(PRIVACY_MANAGE)) throw noPermission(PRIVACY_VIEW);
}

/** The user acting, for the `*_by` columns; a machine principal acts as its user or under its label. */
export function actorId(ctx: OperationContext): string {
  if (ctx.actor.kind === 'user') return ctx.actor.userId;
  return ctx.actor.actsAsUserId ?? `machine:${ctx.actor.principalId}`;
}
