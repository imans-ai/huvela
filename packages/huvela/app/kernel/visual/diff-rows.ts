/**
 * The rows of a before-and-after pane, grouped: which groups changed, how many rows each changed,
 * and which start collapsed. Pure: no Vue, no Nuxt.
 *
 * A group is one fact group, unit or row of the caller's. Values arrive as text, already formatted
 * by the caller; `null` means "nothing" and is shown as a dash. A row says itself whether it
 * changed; when it does not, the text comparison decides.
 */

export interface DiffRow {
  readonly label: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly changed?: boolean;
}

export interface DiffGroup {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly DiffRow[];
}

/** A row as the pane draws it. */
export interface DiffRowView {
  readonly label: string;
  readonly before: string | null;
  readonly after: string | null;
  readonly changed: boolean;
}

/** A group as the pane draws it. */
export interface DiffGroupView {
  readonly key: string;
  readonly label: string;
  readonly rows: readonly DiffRowView[];
  readonly changedCount: number;
  readonly changed: boolean;
  /** Starts collapsed: an unchanged group when the pane collapses them. */
  readonly collapsed: boolean;
}

const blank = (value: string | null) => (value === null || value.trim() === '' ? null : value);

/** Whether a row changed: its own say, else the text before and after differ. */
export function rowChanged(row: DiffRow): boolean {
  if (row.changed !== undefined) return row.changed;
  return blank(row.before) !== blank(row.after);
}

/** The groups as the pane draws them, in the caller's order. */
export function diffGroups(groups: readonly DiffGroup[], options: { readonly collapsedUnchanged?: boolean } = {}): DiffGroupView[] {
  const collapse = options.collapsedUnchanged ?? true;
  return groups.map((group) => {
    const rows = group.rows.map(row => ({ label: row.label, before: blank(row.before), after: blank(row.after), changed: rowChanged(row) }));
    const changedCount = rows.filter(row => row.changed).length;
    return { key: group.key, label: group.label, rows, changedCount, changed: changedCount > 0, collapsed: collapse && changedCount === 0 };
  });
}

/** How many rows changed across the groups. */
export function changedTotal(groups: readonly DiffGroupView[]): number {
  return groups.reduce((sum, group) => sum + group.changedCount, 0);
}
