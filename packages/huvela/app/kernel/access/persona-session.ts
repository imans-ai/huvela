import type { PermissionCode } from '@imans/app-kit';
import type { Ref } from 'vue';

interface PermissionSession {
  readonly user: Readonly<Ref<{ id: string } | null>>;
  readonly organization: Readonly<Ref<{ id: string } | null>>;
  can(permission: PermissionCode): boolean;
}

/** Wrap the Shell's app-scoped session so pages, navigation and action gates use the same check. */
export function installPersonaPermissions(session: PermissionSession, permissions: readonly string[]) {
  const userId = session.user.value?.id;
  const organizationId = session.organization.value?.id;
  const hostCan = session.can.bind(session);
  const held = new Set(permissions);
  const applies = (permission: string) => permission.startsWith('huvela.')
    && permission !== 'huvela.demo.switch'
    && session.user.value?.id === userId && session.organization.value?.id === organizationId;
  session.can = permission => applies(permission) ? held.has(permission) : hostCan(permission);

  // The Shell already runs this check in the browser. Run it during SSR too for demo deep links.
  return (permission: PermissionCode | undefined) => !!permission && applies(permission) && !session.can(permission);
}
