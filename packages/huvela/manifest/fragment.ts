import type { AppNavItem, AppNavSection, AppPermission, PermissionCode } from '@imans/app-kit';

/** The Roles of the standalone Host a fragment may suggest Permissions for. */
export type SuggestedRole = 'owner' | 'admin' | 'editor' | 'viewer';

/** A navigation item contributed to a section declared by the navigation fragment. */
export interface NavItemContribution extends AppNavItem {
  /** Id of the section the item goes in. */
  readonly section: string;
  /** Position inside the section; items without one follow, in fragment order. */
  readonly order?: number;
  /** Optional accordion row within the section. The item keeps its own Permission. */
  readonly navGroup?: string;
}

export type NavGroup = Pick<AppNavItem, 'id' | 'labelKey' | 'icon'> & { readonly section: string };

/**
 * What one module declares to the Manifest. Every Permission a fragment
 * declares must also appear in its suggested `owner` Role and have copy in
 * every UI locale (`test/manifest.test.ts`).
 */
export interface ManifestFragment {
  readonly permissions?: readonly AppPermission[];
  readonly suggestedRoles?: { readonly [Role in SuggestedRole]?: readonly PermissionCode[] };
  /** Only the navigation fragment declares sections. */
  readonly sections?: readonly Omit<AppNavSection, 'items'>[];
  readonly navGroups?: readonly NavGroup[];
  /** Default group for this fragment's leaf rows in each named section. */
  readonly navGroupBySection?: Readonly<Record<string, string>>;
  readonly navItems?: readonly NavItemContribution[];
}

/** Types a module's fragment (`manifest/<module>.ts`). */
export function defineManifestFragment<const F extends ManifestFragment>(fragment: F): F {
  return fragment;
}
