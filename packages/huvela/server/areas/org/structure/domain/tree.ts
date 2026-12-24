/**
 * The Organisational Unit tree over time, as pure functions (ADR 0016). The commands load the
 * Organization's units (their open and close dates) and their version rows (each with its parent
 * over a half-open interval), and ask here:
 *
 * - `treeOn` / `parentOn` / `descendantsOn`: the shape on one date;
 * - `affectedInterval`: the dates a Change or a Correction dated `from` rewrites;
 * - `findCycle`: whether giving a unit a parent over an interval would make it its own ancestor on
 *   any date of that interval, given every other unit's parents on those dates (future moves
 *   included);
 * - `parentGap`: the first date of the interval on which the chosen parent is not open;
 * - `closingBlockers`: the units that would still sit under a unit after it closes.
 *
 * Dates are ISO calendar dates, so comparing their text compares the days.
 */
import type { Id } from '../../../../kernel/ids';
import type { LocalDate } from '../../../../kernel/time';

/** A unit's life: open from `openedOn`, closed from `closedOn` (the first day it no longer exists). */
export interface UnitSpan {
  readonly unitId: Id;
  readonly openedOn: LocalDate;
  readonly closedOn: LocalDate | null;
}

/** One version row of a unit: its parent over `[from, to)`; `to` null runs on. */
export interface ParentSpan {
  readonly unitId: Id;
  readonly parentId: Id | null;
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

export interface UnitHistory {
  readonly units: readonly UnitSpan[];
  readonly versions: readonly ParentSpan[];
}

/** A half-open interval of days; `to` null runs on. */
export interface DayInterval {
  readonly from: LocalDate;
  readonly to: LocalDate | null;
}

/** A unit given `parentId` over an interval. */
export interface ParentProposal extends DayInterval {
  readonly unitId: Id;
  readonly parentId: Id | null;
}

export interface Cycle {
  /** The first date on which the unit would be its own ancestor. */
  readonly date: LocalDate;
  /** The ancestors walked from the proposed parent up to the unit itself. */
  readonly path: readonly Id[];
}

const covers = (interval: DayInterval, date: LocalDate): boolean => interval.from <= date && (interval.to === null || date < interval.to);

/** Whether a unit exists on a date. */
export const openOn = (unit: UnitSpan, date: LocalDate): boolean => covers({ from: unit.openedOn, to: unit.closedOn }, date);

const earlier = (a: LocalDate | null, b: LocalDate | null): LocalDate | null => {
  if (a === null) return b;
  if (b === null) return a;
  return a < b ? a : b;
};

/** Every open unit on a date with its parent (`null` for a root). */
export function treeOn(history: UnitHistory, date: LocalDate): Map<Id, Id | null> {
  const open = new Set(history.units.filter(unit => openOn(unit, date)).map(unit => unit.unitId));
  const tree = new Map<Id, Id | null>();
  for (const version of history.versions) {
    if (open.has(version.unitId) && covers(version, date)) tree.set(version.unitId, version.parentId);
  }
  return tree;
}

/** A unit's parent on a date: `null` for a root, `undefined` when the unit is not open or has no version then. */
export function parentOn(history: UnitHistory, unitId: Id, date: LocalDate): Id | null | undefined {
  const unit = history.units.find(item => item.unitId === unitId);
  if (!unit || !openOn(unit, date)) return undefined;
  const version = history.versions.find(item => item.unitId === unitId && covers(item, date));
  return version ? version.parentId : undefined;
}

/** The units asked and everything under them on a date, each once, open units only, the asked units first. */
export function descendantsOn(history: UnitHistory, unitIds: readonly Id[], date: LocalDate): Id[] {
  const open = treeOn(history, date);
  const children = new Map<Id, Id[]>();
  for (const [unit, parent] of open) {
    if (parent !== null) children.set(parent, [...(children.get(parent) ?? []), unit]);
  }
  const found: Id[] = [];
  const seen = new Set<Id>();
  const queue = unitIds.filter(id => open.has(id));
  while (queue.length > 0) {
    const next = queue.shift()!;
    if (seen.has(next)) continue;
    seen.add(next);
    found.push(next);
    queue.push(...(children.get(next) ?? []));
  }
  return found;
}

/**
 * The dates a write dated `from` rewrites for one unit (the semantics of the `timeline` kernel): a
 * Change holds until the next row that starts after `from`; a Correction replaces the row `from`
 * falls in, up to that row's end.
 */
export function affectedInterval(versions: readonly ParentSpan[], unitId: Id, kind: 'change' | 'correction', from: LocalDate): DayInterval {
  const own = versions.filter(version => version.unitId === unitId);
  if (kind === 'correction') {
    const row = own.find(version => covers(version, from));
    return { from, to: row ? row.to : null };
  }
  const next = own.map(version => version.from).filter(start => start > from).sort()[0];
  return { from, to: next ?? null };
}

/** The history with a unit's parent replaced on an interval (other values are not this module's concern). */
export function withParent(history: UnitHistory, proposal: ParentProposal): UnitHistory {
  const rest: ParentSpan[] = [];
  for (const version of history.versions) {
    if (version.unitId !== proposal.unitId) {
      rest.push(version);
      continue;
    }
    if (version.from < proposal.from) rest.push({ ...version, to: earlier(version.to, proposal.from) });
    if (proposal.to !== null && (version.to === null || version.to > proposal.to)) {
      rest.push({ ...version, from: version.from > proposal.to ? version.from : proposal.to });
    }
  }
  const units = history.units.some(unit => unit.unitId === proposal.unitId)
    ? history.units
    : [...history.units, { unitId: proposal.unitId, openedOn: proposal.from, closedOn: null }];
  return { units, versions: [...rest.filter(version => version.to === null || version.from < version.to), proposal] };
}

/** The dates inside an interval on which anything in the history changes, the interval's start first. */
function boundaries(history: UnitHistory, interval: DayInterval): LocalDate[] {
  const dates = new Set<LocalDate>([interval.from]);
  const inside = (date: LocalDate | null): date is LocalDate => date !== null && covers(interval, date);
  for (const version of history.versions) {
    if (inside(version.from)) dates.add(version.from);
    if (inside(version.to)) dates.add(version.to);
  }
  for (const unit of history.units) {
    if (inside(unit.openedOn)) dates.add(unit.openedOn);
    if (inside(unit.closedOn)) dates.add(unit.closedOn);
  }
  return [...dates].sort();
}

/** The proposal's interval clipped to the dates the unit exists. */
function clipped(history: UnitHistory, proposal: ParentProposal): DayInterval | null {
  const unit = history.units.find(item => item.unitId === proposal.unitId);
  const from = unit && unit.openedOn > proposal.from ? unit.openedOn : proposal.from;
  const to = earlier(proposal.to, unit?.closedOn ?? null);
  return to !== null && to <= from ? null : { from, to };
}

/**
 * Whether giving the unit `parentId` over the proposal's interval makes it its own ancestor on any
 * date of that interval (checked on every date where something in the tree changes, so a move
 * already planned for later counts). `null` when it never does.
 */
export function findCycle(history: UnitHistory, proposal: ParentProposal): Cycle | null {
  if (proposal.parentId === null) return null;
  const interval = clipped(history, proposal);
  if (!interval) return null;
  const next = withParent(history, proposal);
  for (const date of boundaries(next, interval)) {
    const tree = treeOn(next, date);
    const path: Id[] = [];
    let current: Id | null | undefined = proposal.parentId;
    while (current !== null && current !== undefined) {
      path.push(current);
      if (current === proposal.unitId) return { date, path };
      if (path.length > tree.size + 1) break;
      current = tree.get(current);
    }
  }
  return null;
}

/** The first date of the proposal's interval on which the chosen parent does not exist, or `null`. */
export function parentGap(history: UnitHistory, proposal: ParentProposal): LocalDate | null {
  if (proposal.parentId === null) return null;
  const interval = clipped(history, proposal);
  if (!interval) return null;
  const parent = history.units.find(unit => unit.unitId === proposal.parentId);
  if (!parent) return interval.from;
  if (!openOn(parent, interval.from)) return interval.from;
  if (parent.closedOn !== null && (interval.to === null || parent.closedOn < interval.to)) return parent.closedOn;
  return null;
}

/**
 * The units that would still sit under `unitId` on or after `on` (its children on any such date
 * while they are open), so it cannot close on `on`.
 */
export function closingBlockers(history: UnitHistory, unitId: Id, on: LocalDate): Id[] {
  const blockers = new Set<Id>();
  for (const version of history.versions) {
    if (version.parentId !== unitId) continue;
    const child = history.units.find(unit => unit.unitId === version.unitId);
    if (!child) continue;
    const from = version.from > on ? version.from : on;
    const to = earlier(version.to, child.closedOn);
    if (to === null || from < to) blockers.add(version.unitId);
  }
  return [...blockers];
}
