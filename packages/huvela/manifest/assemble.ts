import type { AppNavItem, AppNavSection, AppPermission, PermissionCode } from '@imans/app-kit';
import type { ManifestFragment } from './fragment';

export interface AssembledManifest {
  nav: AppNavSection[];
  permissions: AppPermission[];
  suggestedRoles: Record<string, PermissionCode[]>;
}

/**
 * Merges module fragments into the Manifest's navigation, Permissions and
 * suggested Roles. Order is the fragments' order; a section with no item yet is
 * left out. Refuses a Permission or section declared twice and an item that
 * names an undeclared section, so a bad fragment fails at module evaluation.
 */
export function assembleManifest(fragments: readonly ManifestFragment[]): AssembledManifest {
  const permissions: AppPermission[] = [];
  const suggestedRoles: Record<string, PermissionCode[]> = {};
  const sections: Omit<AppNavSection, 'items'>[] = [];
  const contributions: { section: string; order: number; position: number; item: AppNavItem; navGroup?: string }[] = [];
  const groups = new Map<string, { section: string; item: AppNavItem & { children: AppNavItem[] } }>();

  for (const fragment of fragments) {
    for (const permission of fragment.permissions ?? []) {
      if (permissions.some(declared => declared.code === permission.code)) {
        throw new Error(`Permission ${permission.code} is declared by two Manifest fragments.`);
      }
      permissions.push({ ...permission });
    }
    for (const [role, codes] of Object.entries(fragment.suggestedRoles ?? {})) {
      const granted = (suggestedRoles[role] ??= []);
      for (const code of codes ?? []) if (!granted.includes(code)) granted.push(code);
    }
    for (const section of fragment.sections ?? []) {
      if (sections.some(declared => declared.id === section.id)) {
        throw new Error(`Nav section ${section.id} is declared twice.`);
      }
      sections.push({ ...section });
    }
  }

  for (const fragment of fragments) {
    for (const { section, ...group } of fragment.navGroups ?? []) {
      if (groups.has(group.id) || !sections.some(declared => declared.id === section)) {
        throw new Error(`Nav group ${group.id} is duplicated or names unknown section ${section}.`);
      }
      groups.set(group.id, { section, item: { ...group, children: [] } });
    }
  }

  for (const fragment of fragments) {
    for (const { section, order, navGroup = fragment.navGroupBySection?.[section], ...item } of fragment.navItems ?? []) {
      if (!sections.some(declared => declared.id === section)) {
        throw new Error(`Nav item ${item.id} names section ${section}, which no fragment declares.`);
      }
      if (navGroup && (groups.get(navGroup)?.section !== section || item.children)) {
        throw new Error(`Nav item ${item.id} must be a leaf of a group in its section (${navGroup}).`);
      }
      contributions.push({ section, order: order ?? Number.POSITIVE_INFINITY, position: contributions.length, item, navGroup });
    }
  }

  const nav = sections
    .map(section => ({
      ...section,
      items: contributions
        .filter(contribution => contribution.section === section.id)
        .sort((a, b) => a.order - b.order || a.position - b.position)
        .flatMap(({ item, navGroup }) => {
          const group = navGroup ? groups.get(navGroup) : undefined;
          if (!group) return [item];
          const first = group.item.children.length === 0;
          group.item.children.push(item);
          return first ? [group.item] : [];
        }),
    }))
    .filter(section => section.items.length > 0);

  return { nav, permissions, suggestedRoles };
}
