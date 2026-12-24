/**
 * Which rows of a Nav section a landing page lists. Pure: it reads the Manifests the App Shell
 * holds (`useAppConfig().imansApps`), so a landing page and the sidebar can never disagree.
 */

/** The parts of an App Shell nav row a landing page reads. */
interface NavRow {
  readonly id: string;
  readonly labelKey: string;
  readonly to?: string;
  readonly icon?: string;
  readonly permission?: string;
  readonly disabled?: boolean;
  readonly external?: boolean;
  readonly children?: readonly NavRow[];
}

interface Manifest {
  readonly code: string;
  readonly nav: readonly { readonly id: string; readonly items: readonly NavRow[] }[];
}

/** One destination a landing page offers. */
export interface SectionRow {
  readonly id: string;
  readonly labelKey: string;
  readonly to: string;
  readonly icon: string | undefined;
  /** The row is disabled in the Manifest: its page is not built yet, so the landing says it is coming and does not link it. */
  readonly comingSoon: boolean;
}

export interface SectionRowsOptions {
  /** The app whose section is listed (`huvela`): another app may use the same section id. */
  readonly app: string;
  readonly section: string;
  /** The Host Permission check (`useImansSession().can`). */
  readonly can: (permission: string) => boolean;
  /** A route left out: the landing page's own row. */
  readonly exclude?: string;
}

/**
 * The rows of `section` the viewer may open, in sidebar order, with collapsible groups flattened
 * into their children. Rows the viewer lacks the Permission for, rows with no destination, external
 * links and the landing page itself are left out. A row disabled in the Manifest (its page is not
 * built yet) stays in the list, marked `comingSoon`, so the landing never presents it as working.
 */
export function sectionRows(manifests: readonly Manifest[], options: SectionRowsOptions): SectionRow[] {
  const section = manifests.find(manifest => manifest.code === options.app)?.nav.find(candidate => candidate.id === options.section);
  const rows: SectionRow[] = [];
  const visit = (items: readonly NavRow[]) => {
    for (const item of items) {
      if (item.permission && !options.can(item.permission)) continue;
      if (item.children) {
        visit(item.children);
        continue;
      }
      if (!item.to || item.external || item.to === options.exclude) continue;
      rows.push({ id: item.id, labelKey: item.labelKey, to: item.to, icon: item.icon, comingSoon: item.disabled === true });
    }
  };
  visit(section?.items ?? []);
  return rows;
}
