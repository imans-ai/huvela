/**
 * The roster grid's pure logic: the draft as a map of cells, painting a brush over cells, copying
 * the previous week into a row, the week pages, the findings of each cell, the keyboard (arrows
 * move, a number or a letter picks a brush, `Del` clears) and the publish diff. No Vue, no Nuxt.
 *
 * Painting changes the draft held by the page only; the save and the publication are the writes.
 */
import type { AdHocSegment, DraftShiftInput, FindingSeverity, RosterCell, RosterChange, RosterFinding, RosterMemberRow, RosterTemplate } from './types';

/** A local draft: one shift per relationship and date. */
export type Draft = ReadonlyMap<string, DraftShiftInput>;

/** What a click, a drag or a key puts in a cell. */
export type Brush
  = | { readonly kind: 'work'; readonly templateId: string }
    | { readonly kind: 'standby' }
    | { readonly kind: 'rest' }
    | { readonly kind: 'clear' };

/** The standby a brush paints: a night at home, the shape of the maintenance standby. */
export const STANDBY_SEGMENTS: readonly AdHocSegment[] = [{ kind: 'standby', from: '19:00', to: '07:00', toNextDay: true, location: 'remote' }];

/** Templates reachable by a number key, in palette order. */
export const MAX_HOTKEYS = 9;

const DAY_MS = 86_400_000;

export const cellKey = (relationshipId: string, date: string): string => `${relationshipId}|${date}`;

/** A date moved by whole days (`YYYY-MM-DD`). */
export const shiftDate = (date: string, days: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

function shiftOf(relationshipId: string, cell: RosterCell): DraftShiftInput {
  return {
    relationshipId,
    date: cell.date,
    kind: cell.kind,
    templateId: cell.templateId,
    segments: cell.templateId ? null : (cell.segments ?? null),
    label: cell.label,
  };
}

/** The saved draft of the rows as a local draft. */
export function draftOf(rows: readonly RosterMemberRow[]): Map<string, DraftShiftInput> {
  const draft = new Map<string, DraftShiftInput>();
  for (const row of rows) {
    for (const cell of row.draft) draft.set(cellKey(row.relationshipId, cell.date), shiftOf(row.relationshipId, cell));
  }
  return draft;
}

/** The draft's shifts in a stable order, as a save sends them. */
export function shiftsOf(draft: Draft): DraftShiftInput[] {
  return [...draft.values()].sort((a, b) => a.relationshipId.localeCompare(b.relationshipId) || a.date.localeCompare(b.date));
}

const signature = (shift: DraftShiftInput) => JSON.stringify([shift.relationshipId, shift.date, shift.kind, shift.templateId ?? null, shift.segments ?? null, shift.label ?? null]);

/** Whether two drafts hold the same shifts. */
export function sameDraft(a: Draft, b: Draft): boolean {
  if (a.size !== b.size) return false;
  return [...a.entries()].every(([key, shift]) => {
    const other = b.get(key);
    return other !== undefined && signature(other) === signature(shift);
  });
}

/** One cell the brush may touch: only dates the relationship is in one of the roster's Crews. */
export interface Target {
  readonly relationshipId: string;
  readonly date: string;
}

/** The draft with the brush applied to the targets that are member dates. */
export function paint(draft: Draft, targets: readonly Target[], brush: Brush, memberDates: ReadonlyMap<string, ReadonlySet<string>>): Map<string, DraftShiftInput> {
  const next = new Map(draft);
  for (const target of targets) {
    if (!memberDates.get(target.relationshipId)?.has(target.date)) continue;
    const key = cellKey(target.relationshipId, target.date);
    if (brush.kind === 'clear') next.delete(key);
    else if (brush.kind === 'work') next.set(key, { relationshipId: target.relationshipId, date: target.date, kind: 'work', templateId: brush.templateId, segments: null, label: null });
    else if (brush.kind === 'standby') next.set(key, { relationshipId: target.relationshipId, date: target.date, kind: 'standby', templateId: null, segments: STANDBY_SEGMENTS.map(segment => ({ ...segment })), label: null });
    else next.set(key, { relationshipId: target.relationshipId, date: target.date, kind: 'rest', templateId: null, segments: null, label: null });
  }
  return next;
}

/** A row's week filled from the seven days before it: each date takes what was planned a week earlier, or nothing. */
export function copyPreviousWeek(draft: Draft, relationshipId: string, week: readonly string[], memberDates: ReadonlySet<string>): Map<string, DraftShiftInput> {
  const next = new Map(draft);
  for (const date of week) {
    if (!memberDates.has(date)) continue;
    const source = draft.get(cellKey(relationshipId, shiftDate(date, -7)));
    const key = cellKey(relationshipId, date);
    if (source) next.set(key, { ...source, date, segments: source.segments ? source.segments.map(segment => ({ ...segment })) : null });
    else next.delete(key);
  }
  return next;
}

/** The roster's days in pages of seven, from its first day. */
export function weeksOf(days: readonly string[]): string[][] {
  const weeks: string[][] = [];
  for (let index = 0; index < days.length; index += 7) weeks.push(days.slice(index, index + 7));
  return weeks;
}

/** The key a finding without a date is filed under: its row. */
export const rowKey = (relationshipId: string): string => cellKey(relationshipId, '');

/** Findings by cell (and by row for a finding without a date); a finding about nobody is left to the summary. */
export function findingsByCell(findings: readonly RosterFinding[]): Map<string, RosterFinding[]> {
  const out = new Map<string, RosterFinding[]>();
  for (const finding of findings) {
    if (!finding.relationshipId) continue;
    const key = finding.date ? cellKey(finding.relationshipId, finding.date) : rowKey(finding.relationshipId);
    out.set(key, [...(out.get(key) ?? []), finding]);
  }
  return out;
}

const RANK: Readonly<Record<FindingSeverity, number>> = { block: 3, warn: 2, info: 1 };

/** The worst severity of some findings, or `null`. */
export function worstSeverity(findings: readonly RosterFinding[] | undefined): FindingSeverity | null {
  let worst: FindingSeverity | null = null;
  for (const finding of findings ?? []) {
    if (worst === null || RANK[finding.severity] > RANK[worst]) worst = finding.severity;
  }
  return worst;
}

/** A cell of the grid's focus. */
export interface GridPoint {
  readonly row: number;
  readonly col: number;
}

/** Where an arrow, `Home` or `End` moves the focus; `null` for any other key. */
export function moveFocus(at: GridPoint, key: string, size: { readonly rows: number; readonly cols: number }): GridPoint | null {
  const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), Math.max(max - 1, 0));
  switch (key) {
    case 'ArrowUp': return { row: clamp(at.row - 1, size.rows), col: at.col };
    case 'ArrowDown': return { row: clamp(at.row + 1, size.rows), col: at.col };
    case 'ArrowLeft': return { row: at.row, col: clamp(at.col - 1, size.cols) };
    case 'ArrowRight': return { row: at.row, col: clamp(at.col + 1, size.cols) };
    case 'Home': return { row: at.row, col: 0 };
    case 'End': return { row: at.row, col: clamp(size.cols - 1, size.cols) };
    default: return null;
  }
}

/** The brush a key picks: `1` to `9` a template in palette order, `R` rest, `S` standby, `Delete` or `Backspace` clear. */
export function hotkeyBrush(key: string, templates: readonly RosterTemplate[]): Brush | null {
  if (key === 'Delete' || key === 'Backspace') return { kind: 'clear' };
  const lower = key.toLowerCase();
  if (lower === 'r') return { kind: 'rest' };
  if (lower === 's') return { kind: 'standby' };
  if (/^[1-9]$/.test(key)) {
    const template = templates.slice(0, MAX_HOTKEYS)[Number(key) - 1];
    return template ? { kind: 'work', templateId: template.id } : null;
  }
  return null;
}

/** Whether two brushes are the same. */
export function sameBrush(a: Brush, b: Brush): boolean {
  if (a.kind !== b.kind) return false;
  return a.kind !== 'work' || (b.kind === 'work' && a.templateId === b.templateId);
}

/** The short text of a planned cell: its template name, its label, or its kind's word. */
export function cellCode(shift: Pick<DraftShiftInput, 'kind' | 'templateId' | 'label'> | null | undefined, templates: readonly RosterTemplate[], words: Readonly<Record<'rest' | 'standby' | 'work', string>>): string | null {
  if (!shift) return null;
  if (shift.kind === 'work' && shift.templateId) {
    const template = templates.find(item => item.id === shift.templateId);
    if (template) return template.name;
  }
  return words[shift.kind];
}

/** One changed date of a member, as the publish diff shows it. */
export interface DiffLine {
  readonly date: string;
  readonly change: RosterChange['change'];
  readonly late: boolean;
  readonly before: string | null;
  readonly after: string | null;
}

/** A member's changed dates, before (the version in force) and after (the saved draft). */
export interface DiffMember {
  readonly relationshipId: string;
  readonly name: string | null;
  readonly lines: readonly DiffLine[];
}

/** The publication's changes grouped by member, with the cell text before and after, in the grid's order. */
export function diffMembers(rows: readonly RosterMemberRow[], changes: readonly RosterChange[], text: (cell: RosterCell | null) => string | null): DiffMember[] {
  return rows.flatMap((row) => {
    const mine = changes.filter(change => change.relationshipId === row.relationshipId).sort((a, b) => a.date.localeCompare(b.date));
    if (mine.length === 0) return [];
    return [{
      relationshipId: row.relationshipId,
      name: row.name,
      lines: mine.map(change => ({
        date: change.date,
        change: change.change,
        late: change.late,
        before: text(row.published.find(cell => cell.date === change.date) ?? null),
        after: text(row.draft.find(cell => cell.date === change.date) ?? null),
      })),
    }];
  });
}

/** A finding's parameters made readable: seconds as hours, the rest as given. */
export function findingParams(params: Readonly<Record<string, string | number>>, hours: (seconds: number) => string): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(params)) out[key] = typeof value === 'number' && /seconds$/i.test(key) ? hours(value) : value;
  return out;
}

/** The viewer's local date (`YYYY-MM-DD`), where a page starts its range. */
export function localDate(now: Date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
